import Anthropic from "@anthropic-ai/sdk";
import { execInContainer } from "./sandbox";


const client = new Anthropic({
    apiKey:process.env.CLAUDE_API_KEY
});
const MODEL = "claude-sonnet-5-5";

const SYSTEM = `You are a software engineer working in a git repository at /work.
Use the bash tool to explore the code, edit files and run tests.
You have no network access, so do not try to install or download anything.
Make the smallest change that completes the task, and run the tests to verify it.
When the task is done and verified, reply with a short summary and stop.`;

const tools: Anthropic.Tool[] = [
  {
    name: "bash",
    description:
      "Run a shell command in /work (the project directory) inside a sandbox with no network. Returns the exit code, stdout and stderr.",
    input_schema: {
      type: "object",
      properties: {
        command: { type: "string", description: "The shell command to run" },
      },
      required: ["command"],
    },
  },
];

async function runTool(exec: Exec, container: string, name: string, input: any): Promise<string> {
  if (name === "bash") return await exec(container, String(input.command));
  return `error: unknown tool ${name}`;
}

// export async function runAgent(
//   container: string,
//   task: string,
//   maxSteps = 20,
// ): Promise<string> {
//   const messages: Anthropic.MessageParam[] = [{ role: "user", content: task }];

//   for (let step = 1; step <= maxSteps; step++) {
//     const res = await client.messages.create({
//       model: MODEL,
//       max_tokens: 2048,
//       system: SYSTEM,
//       tools,
//       messages,
//     });

//     // Finished: the model answered in words
//     if (res.stop_reason !== "tool_use") {
//       return res.content
//         .filter((b): b is Anthropic.TextBlock => b.type === "text")
//         .map((b) => b.text)
//         .join("\n");
//     }

//     messages.push({ role: "assistant", content: res.content });

//     const results: Anthropic.ToolResultBlockParam[] = [];
//     for (const block of res.content) {
//       if (block.type !== "tool_use") continue;
//       const cmd = (block.input as any).command;
//       console.log(`[step ${step}] $ ${cmd}`);
//       try {
//         const output = await runTool(container, block.name, block.input);
//         results.push({ type: "tool_result", tool_use_id: block.id, content: output });
//       } catch (e) {
//         results.push({
//           type: "tool_result",
//           tool_use_id: block.id,
//           content: `error: ${(e as Error).message}`,
//           is_error: true,
//         });
//       }
//     }
//     messages.push({ role: "user", content: results });
//   }

//   return "stopped: step limit reached";
// }

type Exec = (container: string, command: string) => Promise<string>;

const MAX_TOKENS_CEILING = 16_000;

// The only parts of the SDK client the loop uses, so a test can pass a fake one.
type ModelClient = {
  messages: {
    create(params: Anthropic.MessageCreateParamsNonStreaming): PromiseLike<Anthropic.Message>;
  };
};

export type AgentOptions = {
  maxSteps?: number;
  maxTokens?: number;
  client?: ModelClient;
  exec?: Exec;
  log?: (line: string) => void;
};



async function executeToolBlocks(
  content: Anthropic.ContentBlock[],
  exec: AgentOptions["exec"] = execInContainer,
  container: string,
): Promise<Anthropic.ToolResultBlockParam[]> {
  const results: Anthropic.ToolResultBlockParam[] = [];

  for (const block of content) {
    if (block.type !== "tool_use") continue;

    const output = await runTool(exec, container, block.name, block.input);
    results.push({
      type: "tool_result",
      tool_use_id: block.id,
      content: output,
    });
  }

  return results;
}

function extractText(content: Anthropic.ContentBlock[]): string {
  return content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n");
}

export async function runAgent(
  container: string,
  task: string,
  options: AgentOptions = {},
): Promise<string> {
  const model = options.client ?? client;
  const exec = options.exec ?? execInContainer;
  const log=options.log ?? console.log;
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: task }]; // the memory

  let maxTokens=2048;

  for(let step=1;step<=(options.maxSteps??20);step++) {
    const res = await model.messages.create({
      model: MODEL,
      max_tokens: maxTokens,
      system: SYSTEM,
      tools,
      messages,
    });


    const u = res.usage;
    if (u) {
      const context =
        u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
      log(`[step ${step}] context: ${context} tokens, output: ${u.output_tokens}`);
    }
    if(res.stop_reason==="max_tokens"){
      if(maxTokens>=MAX_TOKENS_CEILING){
        return "stopped: max_tokens";
      }
      maxTokens=Math.min(maxTokens*2,MAX_TOKENS_CEILING);
      continue;
    }


    const results: Anthropic.ToolResultBlockParam[] = [];

        for (const block of res.content) {
      if (block.type === "tool_use") {
        try {
          log(`[step ${step}] $ ${(block.input as any).command}`);
          const output = await runTool(exec, container, block.name, block.input);
          results.push({ type: "tool_result", tool_use_id: block.id, content: output });
        } catch (e) {
          results.push({
            type: "tool_result",
            tool_use_id: block.id,
            content: `error: ${(e as Error).message}`,
            is_error: true,
          });
        }
      }
    }


    if (res.stop_reason !== "tool_use") {
      return res.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n");
    }

    
    

    messages.push({ role: "assistant", content: res.content }); // what the model asked
    messages.push({ role: "user", content: results });          // what happened
  }

  return "stopped: step limit reached";
}