/* The repository /admin publishes to and the GitHub token shapes it accepts.
   No browser storage here, so the server gate (`lib/admin/vouch.ts`) and the editor both import it. */

export const REPO = {
  owner: "gigolajulian",
  repo: "juliangigola-com",
  branch: "main",
};
/** GitHub's REST API, for the reads and commits /admin makes. */
export const GITHUB_API = "https://api.github.com";

/** Whether a pasted key looks like one of the two GitHub token kinds /admin is set up with: classic or fine-grained. */
export const isGithubToken = (k: string) => /^(ghp_|github_pat_)/.test(k);

/** The token the editor holds when signed in through Cloudflare Access: no token, the Worker's own (`app/api/admin/github`). */
export const SERVER_TOKEN = "access";

/** Where a repo call goes: GitHub with a pasted token, else this site's pass-through (browser only for the latter). */
export const repoBase = (token: string) =>
  token === SERVER_TOKEN ? `${location.origin}/api/admin/github` : `${GITHUB_API}/repos/${REPO.owner}/${REPO.repo}`;

/** The auth header for a repo call: none through the pass-through, where the Access cookie signs it in. */
export const repoAuth = (token: string): Record<string, string> => (token === SERVER_TOKEN ? {} : { Authorization: `Bearer ${token}` });

const B = REPO.branch;
const ALLOWED: [method: string, path: RegExp][] = [
  ["GET", /^contents\/[\w\-./]+$/],
  ["GET", new RegExp(`^git/ref/heads/${B}$`)],
  ["GET", /^git\/commits\/[0-9a-f]{40}$/],
  ["POST", /^git\/(blobs|trees|commits)$/],
  ["PATCH", new RegExp(`^git/refs/heads/${B}$`)],
];

/** The calls the pass-through forwards: the ones the editor makes, on this repo, no `..`. */
export const allowed = (method: string, path: string) => !path.includes("..") && ALLOWED.some(([m, re]) => m === method && re.test(path));
