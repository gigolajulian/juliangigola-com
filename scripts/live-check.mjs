#!/usr/bin/env node
/* After a deploy: does every page load its own CSS and JS?
 *
 * 2026-10-16 the homepage reached visitors unstyled: a cached copy from the
 * previous build linked a stylesheet the deploy had removed (#186). This
 * reads the sitemap, fetches each page, and checks that every
 * /_next/static file the page links answers 200. It also flags a page
 * served from the edge cache (`CF-Cache-Status: HIT`), which should never
 * happen with Workers Caching off.
 *
 *   node scripts/live-check.mjs              # https://juliangigola.com
 *   node scripts/live-check.mjs <origin>     # another origin
 *
 * Wait about 90 seconds after a deploy goes live before running it.
 * Not named check-*.mjs on purpose: the commit gate runs those offline.
 * On juliangigola.com it also checks /api/build is main and /m/build (the booking
 * Worker) carries main's last change to the Worker (scripts/worker-changed.mjs).
 * Exits 1 on any failure. About 150 requests: pages once, files once each.
 */

const origin = (process.argv[2] ?? "https://juliangigola.com").replace(/\/$/, "");
const sitemap = await (await fetch(`${origin}/sitemap.xml`)).text();
// Gallery and photo pages share their chunks with the page above them, so
// the top-level pages cover every stylesheet. ponytail: all 119 if that changes.
const pages = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)]
  .map((m) => m[1].replace(/^https:\/\/juliangigola\.com/, origin))
  .filter((u) => new URL(u).pathname.split("/").filter(Boolean).length <= 1);

const failures = [];
const assets = new Map(); // file -> first page that linked it

for (const page of pages) {
  const res = await fetch(page, { headers: { "cache-control": "no-cache" } });
  if (!res.ok) failures.push(`${res.status} page ${page}`);
  if (res.headers.get("cf-cache-status") === "HIT") failures.push(`HIT (edge cache) ${page}`);
  const html = await res.text();
  for (const [, file] of html.matchAll(/["'](\/_next\/static\/[^"'?#]+\.(?:css|js))/g)) if (!assets.has(file)) assets.set(file, page);
}

for (const [file, page] of assets) {
  const res = await fetch(origin + file, { method: "HEAD" });
  if (res.status !== 200) failures.push(`${res.status} ${file} (linked from ${page})`);
}

// The live build must be main's newest commit (`/api/build`, #187 over #185).
if (origin === "https://juliangigola.com") {
  const { sha } = await (await fetch(`${origin}/api/build`, { headers: { "cache-control": "no-cache" } })).json();
  const { execFileSync } = await import("node:child_process");
  const head = execFileSync("git", ["ls-remote", "https://github.com/gigolajulian/juliangigola-com.git", "refs/heads/main"], {
    encoding: "utf8",
  }).split(/\s/)[0];
  if (sha !== head) failures.push(`live build ${String(sha).slice(0, 7)} is not main ${head.slice(0, 7)}`);
  else console.log(`live build is main ${head.slice(0, 7)}`);

  // The booking Worker deploys apart (scripts/release.sh): its stamped commit must contain main's last change to it.
  // shortcut: the import graph is this checkout's (release.sh runs it on origin/next, a superset of main).
  const res = await fetch(`${origin}/m/build?x=${Date.now()}`, { headers: { "cache-control": "no-cache" } });
  const wsha = res.ok ? (await res.json()).sha : null;
  if (!wsha) failures.push(`booking Worker has no build stamp (/m/build ${res.status}): deploy it through scripts/release.sh`);
  else {
    execFileSync("git", ["fetch", "-q", "origin", "main"]);
    const { lastChange } = await import("./worker-changed.mjs");
    const need = lastChange("origin/main");
    try {
      execFileSync("git", ["merge-base", "--is-ancestor", need, wsha], { stdio: "ignore" });
      console.log(`booking Worker ${wsha.slice(0, 7)} has main's last Worker change ${need.slice(0, 7)}`);
    } catch {
      failures.push(`booking Worker ${wsha.slice(0, 7)} is older than main's last Worker change ${need.slice(0, 7)} (or unknown here)`);
    }
  }
}

console.log(`${pages.length} pages, ${assets.size} files`);
if (failures.length) {
  console.log(failures.join("\n"));
  process.exit(1);
}
console.log("ok: every page loads its CSS and JS, nothing from the edge cache");
