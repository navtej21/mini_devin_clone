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