#!/usr/bin/env node
/* Does a release change the booking Worker (`worker/`, `juliangigola-booking`)?
 *
 * The Worker bundles shared code from lib/, so "changed" is: any file under
 * worker/, any file its bundle imports, or package-lock.json when the bundle
 * pulls from node_modules. The import list comes from wrangler's own bundle
 * (`wrangler deploy --dry-run --metafile`), never a hand-kept list, and is read
 * from the checkout this runs in: check out the release commit first.
 *
 *   node scripts/worker-changed.mjs <base> [head]   prints the changed Worker files;
 *                                                   exit 0 changed, 3 unchanged, 1 error
 *   node scripts/worker-changed.mjs --last <ref>    prints the last commit on <ref> that changed the Worker
 *
 * Used by scripts/release.sh (deploy or not) and scripts/live-check.mjs (is the live Worker new enough).
 * Not named check-*.mjs on purpose: the commit gate runs those offline, and this one bundles (about 10 s).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { pathToFileURL } from "node:url";

const LOCK = "package-lock.json";

/** Repo-relative posix paths of the bundle's own files, from an esbuild metafile whose paths are relative to worker/. */
export function workerFiles(meta) {
  const files = new Set();
  let packages = false;
  for (const key of Object.keys(meta.inputs)) {
    const p = posix.normalize(posix.join("worker", key.replace(/\\/g, "/")));
    if (p.split("/").includes("node_modules")) packages = true;
    else files.add(p);
  }
  if (packages) files.add(LOCK);
  return files;
}

/** The changed paths that change the Worker: anything under worker/, or a file of its bundle. */
export const touches = (changed, files) => changed.filter((f) => f.startsWith("worker/") || files.has(f));

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

/** Bundles the Worker in this checkout (dry run, uploads nothing) and returns its files. */
export function graph() {
  const root = git("rev-parse", "--show-toplevel");
  const out = mkdtempSync(join(tmpdir(), "worker-graph-"));
  try {
    execFileSync(process.execPath, [join(root, "node_modules/wrangler/bin/wrangler.js"), "deploy", "-c", "worker/wrangler.jsonc", "--dry-run", "--outdir", out, "--metafile", join(out, "meta.json")], {
      cwd: root,
      stdio: ["ignore", "ignore", "inherit"],
    });
    const files = workerFiles(JSON.parse(readFileSync(join(out, "meta.json"), "utf8")));
    // A metafile path that resolves to nothing means wrangler changed its base folder: fail loud, never under-count.
    const lost = [...files].filter((f) => !existsSync(join(root, f)));
    if (lost.length) throw new Error(`metafile paths do not resolve from worker/: ${lost.slice(0, 3).join(", ")}`);
    return files;
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

/** The newest commit on `ref` that changed the Worker, by the current checkout's import graph. */
export const lastChange = (ref, files = graph()) => git("log", "-1", "--format=%H", ref, "--", "worker", ...files);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [a, b = "HEAD"] = process.argv.slice(2);
    if (!a) throw new Error("usage: worker-changed.mjs <base> [head] | --last <ref>");
    if (a === "--last") console.log(lastChange(b));
    else {
      const hit = touches(git("diff", "--name-only", a, b).split("\n").filter(Boolean), graph());
      if (hit.length) console.log(hit.join("\n"));
      process.exit(hit.length ? 0 : 3);
    }
  } catch (e) {
    console.error(`worker-changed: ${e.message}`);
    process.exit(1);
  }
}
