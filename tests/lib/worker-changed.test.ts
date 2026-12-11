import { describe, expect, it } from "vitest";
import { touches, workerFiles } from "../../scripts/worker-changed.mjs";

/* Release change detection for the booking Worker: which diffs make release.sh deploy it. */

const meta = (...inputs: string[]) => ({ inputs: Object.fromEntries(inputs.map((k) => [k, { bytes: 1, imports: [] }])) });

describe("worker-changed", () => {
  it("maps metafile inputs (relative to worker/) to repo paths, and node_modules to the lockfile", () => {
    const files = workerFiles(meta("index.ts", "booking-lock.ts", "../lib/seal.ts", "..\\lib\\leads\\mail\\track.ts", "../node_modules/x/index.js"));
    expect([...files].sort()).toEqual(["lib/leads/mail/track.ts", "lib/seal.ts", "package-lock.json", "worker/booking-lock.ts", "worker/index.ts"]);
    expect(workerFiles(meta("index.ts")).has("package-lock.json")).toBe(false);
  });

  it("counts worker/, imported lib files and the lockfile; ignores the site's own files", () => {
    const files = workerFiles(meta("index.ts", "../lib/seal.ts", "../node_modules/x/index.js"));
    expect(touches(["app/page.tsx", "lib/flags.ts", "RELEASES.md", "version.json"], files)).toEqual([]);
    expect(touches(["app/page.tsx", "lib/seal.ts"], files)).toEqual(["lib/seal.ts"]);
    expect(touches(["worker/wrangler.jsonc"], files)).toEqual(["worker/wrangler.jsonc"]);
    expect(touches(["package-lock.json"], files)).toEqual(["package-lock.json"]);
  });
});
