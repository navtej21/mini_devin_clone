import { expect, test } from "bun:test";
import { runAgent } from "../src/agent";

test("returns the model's answer", async () => {
  // Arrange: a fake model that always replies "hello"
  const client = {
    messages: {
      create: async () => ({ content: [{ type: "text", text: "hello" }] }),
    },
  };

  // Act: run the agent with the fake instead of the real API
  const answer = await runAgent("container", "say hello", { client: client as any });

  // Assert
  expect(answer).toBe("hello");
});


test("runs the command the model asks for", async () => {
  const ran: string[] = [];

  await runAgent("container", "list the files", {
    client: { messages: { create: async () => ({ content: [{ type: "tool_use", id: "t1", name: "bash", input: { command: "ls" } }] }) } } as any,
    exec: async (_, cmd) => (ran.push(cmd), "exit code: 0"),
  });

  expect(ran).toEqual(["ls"]);
});

test("sends the command's output back and asks again", async () => {
  // Arrange: first reply asks for a command, second reply is the final answer
  const replies = [
    { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "bash", input: { command: "ls" } }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "done" }] },
  ];
  const requests: any[] = [];
  const client = {
    messages: {
      create: async (params: any) => {
        requests.push(structuredClone(params)); // keep a snapshot of what was sent
        return replies.shift();
      },
    },
  };

  // Act
  const answer = await runAgent("container", "list the files", {
    client: client as any,
    exec: async () => "a.txt",
  });

  // Assert
  expect(answer).toBe("done");
  expect(requests[1].messages[2]).toEqual({
    role: "user",
    content: [{ type: "tool_result", tool_use_id: "t1", content: "a.txt" }],
  });
});


test("stops after the step limit",async ()=>{

  let calls=0;

  const client={

    messages:{
      create:async ()=>{
        calls++;
        if(calls>10){
          throw new Error("the agent never stop")
        }

        return{

          stop_reason:"tool_use",
          content:[
            {
              type:"tool_use",
              id:"t1",
              name:"bash",
              input:{
                command:"ls"
              }
            }
          ]
        }
      }
    }
  }


  const answer = await runAgent("container", "loop forever", {
    client: client as any,
    exec: async () => "a.txt",
    maxSteps: 3,
  });

    expect(answer).toBe("stopped: step limit reached");
  expect(calls).toBe(3);

});

test("retries a cut-off reply with more room", async () => {
  // Arrange: the first reply is cut off, the second is complete
  const replies = [
    { stop_reason: "max_tokens", content: [{ type: "text", text: "I will now ed" }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "done" }] },
  ];
  const limits: number[] = [];
  const client = {
    messages: {
      create: async (params: any) => {
        limits.push(params.max_tokens); // remember how much room each call asked for
        return replies.shift();
      },
    },
  };

  // Act
  const answer = await runAgent("container", "task", { client: client as any });

  // Assert
  expect(answer).toBe("done");
  expect(limits).toEqual([2048, 4096]);
});

test("never runs a cut-off command", async () => {
  // Arrange: the first reply is a half-written command
  const replies = [
    { stop_reason: "max_tokens", content: [{ type: "tool_use", id: "t1", name: "bash", input: { command: "rm -rf sr" } }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "done" }] },
  ];
  const client = { messages: { create: async () => replies.shift() } };
  const ran: string[] = [];

  // Act
  await runAgent("container", "task", {
    client: client as any,
    exec: async (_, cmd) => (ran.push(cmd), "exit code: 0"),
  });

  // Assert: nothing was run
  expect(ran).toEqual([]);
});

test("gives up when the ceiling is still not enough", async () => {
  // Arrange: a fake model whose reply is ALWAYS cut off
  const limits: number[] = [];
  const client = {
    messages: {
      create: async (params: any) => {
        limits.push(params.max_tokens);
        return { stop_reason: "max_tokens", content: [{ type: "text", text: "..." }] };
      },
    },
  };

  // Act
  const answer = await runAgent("container", "task", { client: client as any });

  // Assert: it tried 4 sizes, then stopped and said why
  expect(answer).toBe("stopped: max_tokens");
  expect(limits).toEqual([2048, 4096, 8192, 16000]);
});

test("tells the model when a command fails to run", async () => {
  // Arrange: the model asks for "ls", but the runner is broken
  const replies = [
    { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "bash", input: { command: "ls" } }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "done" }] },
  ];
  const requests: any[] = [];
  const client = {
    messages: {
      create: async (params: any) => {
        requests.push(structuredClone(params));
        return replies.shift();
      },
    },
  };

  // Act
  const answer = await runAgent("container", "list the files", {
    client: client as any,
    exec: async () => {
      throw new Error("docker is down");
    },
  });

  // Assert: no crash, and the model was told what went wrong
  expect(answer).toBe("done");
  expect(requests[1].messages[2].content[0]).toEqual({
    type: "tool_result",
    tool_use_id: "t1",
    content: "error: docker is down",
    is_error: true,
  });
});

test("logs how big the context is at each step", async () => {
  // Arrange: a fake reply that also reports token usage, like the real API
  const client = {
    messages: {
      create: async () => ({
        stop_reason: "end_turn",
        content: [{ type: "text", text: "done" }],
        usage: {
          input_tokens: 10,                  // sent at full price
          output_tokens: 5,                  // written by the model
          cache_creation_input_tokens: 200,  // saved to the cache
          cache_read_input_tokens: 3000,     // reused from the cache
        },
      }),
    },
  };
  const lines: string[] = [];

  // Act: collect the log lines instead of printing them
  await runAgent("container", "task", {
    client: client as any,
    log: (line) => lines.push(line),
  });

  // Assert: 10 + 200 + 3000 = 3210
  expect(lines).toContain("[step 1] context: 3210 tokens, output: 5");
});

test("logs each command before running it", async () => {
  // Arrange: one command, then the final answer
  const replies = [
    { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "bash", input: { command: "ls" } }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "done" }] },
  ];
  const client = { messages: { create: async () => replies.shift() } };
  const lines: string[] = [];

  // Act
  await runAgent("container", "list the files", {
    client: client as any,
    exec: async () => "a.txt",
    log: (line) => lines.push(line),
  });

  // Assert
  expect(lines).toContain("[step 1] $ ls");
});