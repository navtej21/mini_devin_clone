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

async function runTool(container: string, name: string, input: any): Promise<string> {
  if (name === "bash") return await execInContainer(container, String(input.command));
  return `error: unknown tool ${name}`;
}

export async function runAgent(
  container: string,
  task: string,
  maxSteps = 20,
): Promise<string> {
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: task }];

  for (let step = 1; step <= maxSteps; step++) {
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 2048,
      system: SYSTEM,
      tools,
      messages,
    });

    // Finished: the model answered in words
    if (res.stop_reason !== "tool_use") {
      return res.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n");
    }

    messages.push({ role: "assistant", content: res.content });

    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const block of res.content) {
      if (block.type !== "tool_use") continue;
      const cmd = (block.input as any).command;
      console.log(`[step ${step}] $ ${cmd}`);
      try {
        const output = await runTool(container, block.name, block.input);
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
    messages.push({ role: "user", content: results });
  }

  return "stopped: step limit reached";
}