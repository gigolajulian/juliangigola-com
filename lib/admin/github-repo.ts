/* The repository /admin publishes to and the calls its pass-through forwards.
   No browser storage here, so the Worker route and the editor both import it. */

export const REPO = {
  owner: "gigolajulian",
  repo: "juliangigola-com",
  branch: "main",
};
/** GitHub's REST API, which the Worker's pass-through calls for /admin. */
export const GITHUB_API = "https://api.github.com";

/** The token the editor holds when signed in through Cloudflare Access: no token, the Worker's own (`app/api/admin/github`). The only one. */
export const SERVER_TOKEN = "access";

/** Where the editor's repo calls go: this site's pass-through, signed in by the Access cookie (browser only). */
export const repoBase = () => `${location.origin}/api/admin/github`;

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
