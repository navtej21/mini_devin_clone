import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({apiKey:process.env.CLAUDE_API_KEY});

const tools = [{
  name: "add",
  description: "Add two numbers and return the sum.",
  input_schema: {
    type: "object" as const,
    properties: { a: { type: "number" }, b: { type: "number" } },
    required: ["a", "b"],
  },
}];


function runTool(name: string, input: any): string {
  if (name === "add") return String(input.a + input.b);
  return `error: unknown tool ${name}`;
}


export async function runAgent(task: string) {
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: task }];

  while (true) {
    const res = await client.messages.create({
      model: "claude-sonnet-5-5",
      max_tokens: 1024,
      tools,
      messages,
    });
    messages.push({ role: "assistant", content: res.content });

    const toolCalls = res.content.filter((b) => b.type === "tool_use");
    if (toolCalls.length === 0) {
      return res.content.find((b) => b.type === "text")?.text;   // done
    }

    messages.push({
      role: "user",
      content: toolCalls.map((c) => ({
        type: "tool_result" as const,
        tool_use_id: c.id,
        content: runTool(c.name, c.input),
      })),
    });
  }
}

console.log(await runAgent("What is 1234 + 5678? Use the tool."));