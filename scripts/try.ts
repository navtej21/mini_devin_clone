import { startContainer, execInContainer, removeContainer } from "../src/sandbox";

const name = `devin-try-${Date.now()}`;
await startContainer(name, "C:\\Users\\Navtej\\devin-workspace");
try {
  console.log(await execInContainer(name, "ls -la"));
  console.log(await execInContainer(name, "exit 3"));
  console.log(await execInContainer(name, "sleep 5", 2));
} finally {
  await removeContainer(name);
}