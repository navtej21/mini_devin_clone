import { git } from "./repo";

export function parseRepo(url: string) {
  const m = url.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/);
  if (!m) throw new Error("only github.com repo URLs are supported");
  return { owner: m[1]!, repo: m[2]! };
}

// Push using the token for this one command only. It is never written to .git/config.
export async function pushBranch(dir: string, branch: string, token: string) {
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  const r = await git(dir, [
    "-c", `http.https://github.com/.extraheader=AUTHORIZATION: basic ${basic}`,
    "push", "origin", branch,
  ]);
  if (r.exitCode !== 0) {
    throw new Error(`push failed: ${r.stderr.trim().replaceAll(basic, "***")}`);
  }
}

export async function openPR(o: {
  owner: string; repo: string; token: string;
  head: string; base: string; title: string; body: string;
}): Promise<string> {
  const res = await fetch(`https://api.github.com/repos/${o.owner}/${o.repo}/pulls`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${o.token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "mini-devin",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ title: o.title, head: o.head, base: o.base, body: o.body }),
  });
  const data: any = await res.json();
  if (res.status !== 201) throw new Error(`PR failed: ${res.status} ${JSON.stringify(data)}`);
  return data.html_url;
}