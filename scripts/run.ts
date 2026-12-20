import { startContainer, removeContainer } from "../src/sandbox";
import { runAgent } from "../src/agent";

const WORKSPACE = "C:\\Users\\Navtej\\mini-devin\\devin-workspace\\mini_devin_clone";
const task =
  process.argv[2] ??
  "List the files in the project, then run the tests and tell me the result.";

const name = `devin-${Date.now()}`;
await startContainer(name, WORKSPACE);
try {
  console.log(await runAgent(name, task));
} finally {
  await removeContainer(name);
}