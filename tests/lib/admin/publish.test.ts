import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Draft } from "@/lib/admin/publish";
import { reply } from "../../backend/fakes";

/* `lib/admin/publish.ts`: the editor reading the repo and committing its
   draft. GitHub's Git Data calls (`commitFiles`, `readFile`) are stood in;
   the contents API is a mocked fetch. A publish must refuse rather than
   overwrite anything that moved in the repo since the page loaded. */

const gh = vi.hoisted(() => ({ readFile: vi.fn(), commitFiles: vi.fn() }));
vi.mock("@/lib/admin/admin-github", async (real) => ({ ...(await real<object>()), ...gh }));
const { loadRepo, publishDraft } = await import("@/lib/admin/publish");

const empty = (): Draft => ({
  hidden: [],
  unlisted: [],
  categories: {},
  frames: {},
  credits: {},
  copy: {},
  order: [],
  covers: {},
  avatars: {},
  slugs: {},
  spreads: {},
  bts: {},
});
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const site = { featured: ["café"] };
const contents = (sha: string) => reply({ sha, content: b64(JSON.stringify(site)).replace(/(.{60})/g, "$1\n") });

let fetch: ReturnType<typeof vi.fn>;
const removeItem = vi.fn();
beforeEach(() => {
  fetch = vi.fn(async () => contents("sha1"));
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("localStorage", { removeItem });
  vi.stubGlobal("location", { origin: "https://juliangigola.com" });
  gh.readFile.mockReset().mockResolvedValue(null);
  gh.commitFiles.mockReset().mockResolvedValue(undefined);
  removeItem.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe("loadRepo", () => {
  it("reads site.json from its wrapped base64 and adopts the repo's project list", async () => {
    gh.readFile.mockResolvedValue(JSON.stringify({ projects: [], trash: [], hidden: ["old"] }));
    const out = await loadRepo("tok", empty());
    expect(out).toMatchObject({ sha: "sha1", content: site });
    expect("repo" in out && out.repo.hidden).toEqual(["old"]);
    // Through the site's pass-through, with no token from the browser: the Access cookie signs it in.
    expect(String(fetch.mock.calls[0][0])).toBe("https://juliangigola.com/api/admin/github/contents/content/site.json?ref=main");
    expect((fetch.mock.calls[0][1] as RequestInit & { headers: Record<string, string> }).headers.Authorization).toBeUndefined();
  });

  it("says signed out on a 401, keeps nothing, and names a token that cannot see the repo", async () => {
    fetch.mockResolvedValueOnce(reply({ message: "Not authorized." }, 401));
    expect(await loadRepo("tok", empty())).toEqual({ status: 401, error: expect.stringContaining("sign in again") });
    expect(removeItem).not.toHaveBeenCalled();
    fetch.mockResolvedValueOnce(reply({}, 404));
    expect(await loadRepo("tok", empty())).toEqual({ status: 404, error: expect.stringContaining("Contents: read and write") });
    fetch.mockResolvedValueOnce(reply({ message: "slow down" }, 403));
    expect(await loadRepo("tok", empty())).toEqual({ status: 403, error: "GitHub said 403: slow down" });
  });

  it("says GitHub is unreachable instead of throwing, after its retries", async () => {
    for (let i = 0; i < 3; i++) fetch.mockRejectedValueOnce(new TypeError("offline"));
    expect(await loadRepo("tok", empty())).toEqual({ error: "Could not reach GitHub: TypeError: offline" });
  });
});

describe("publishDraft and a price that cannot go on the site", () => {
  const publish = (from: number | null) =>
    publishDraft({
      token: "tok",
      sha: "sha1",
      draft: { ...site, sessions: [{ slug: "portraits", name: "Portraits", from }] } as never,
      manifest: empty(),
      manifestMoved: false,
      baseline: empty(),
      reframed: {},
      bts: {},
      uploads: {},
      onStatus: vi.fn(),
    });

  it("refuses it before anything is read or written, and says which and why", async () => {
    for (const bad of [0, -1, 450.5, 10]) expect(await publish(bad)).toEqual({ error: expect.stringMatching(/^Not published\. Portraits price: /) });
    expect(fetch).not.toHaveBeenCalled();
    expect(gh.commitFiles).not.toHaveBeenCalled();
  });
  it("publishes a price that leaves a deposit of half, and one left empty", async () => {
    for (const ok of [600, null]) expect(await publish(ok)).not.toHaveProperty("error");
    expect(gh.commitFiles).toHaveBeenCalledTimes(2);
  });
});

describe("publishDraft", () => {
  const args = (over: Partial<Parameters<typeof publishDraft>[0]> = {}) => ({
    token: "tok",
    sha: "sha1",
    draft: site as never,
    manifest: empty(),
    manifestMoved: false,
    baseline: empty(),
    reframed: {},
    bts: {},
    uploads: {},
    onStatus: vi.fn() as (s: unknown) => void,
    ...over,
  });

  it("commits site.json alone when only the content moved, and returns the new sha", async () => {
    fetch.mockResolvedValueOnce(contents("sha1")).mockResolvedValueOnce(contents("sha2"));
    const a = args();
    expect(await publishDraft(a)).toEqual({ sha: "sha2", written: a.baseline });
    const { files, message } = gh.commitFiles.mock.calls[0][0];
    expect(message).toBe("Update site content from /admin");
    expect(files.map((f: { path: string }) => f.path)).toEqual(["content/site.json"]);
    expect(files[0].content).toBe(`${JSON.stringify(site, null, 2)}\n`);
  });

  it("refuses when site.json moved since the page loaded", async () => {
    fetch.mockResolvedValueOnce(contents("other"));
    expect(await publishDraft(args())).toEqual({ error: expect.stringContaining("content changed in the repo") });
    expect(gh.commitFiles).not.toHaveBeenCalled();
  });

  it("refuses when the project list moved since the page loaded", async () => {
    gh.readFile.mockResolvedValue(JSON.stringify({ projects: [], trash: [], hidden: ["someone-else"] }));
    expect(await publishDraft(args({ manifestMoved: true }))).toEqual({ error: expect.stringContaining("project list changed") });
    expect(gh.commitFiles).not.toHaveBeenCalled();
  });

  it("commits both files together, plus only the uploads a gallery still uses", async () => {
    const manifest = { ...empty(), hidden: ["b", "a"] };
    const reframed = { p: ["/work/p/1.jpg"] } as never;
    const uploads = { "public/work/p/1.jpg": { base64: "AAA" }, "public/work/p/dropped.jpg": { base64: "BBB" } };
    const out = await publishDraft(args({ manifestMoved: true, manifest, reframed, uploads }));
    expect("written" in out && out.written.hidden).toEqual(["a", "b"]);
    const { files, message } = gh.commitFiles.mock.calls[0][0];
    expect(message).toBe("Update site content and projects from /admin");
    expect(files.map((f: { path: string; encoding: string }) => [f.path, f.encoding])).toEqual([
      ["content/site.json", "utf-8"],
      ["content/projects.json", "utf-8"],
      ["public/work/p/1.jpg", "base64"],
    ]);
  });

  it("reports progress while committing, and a failed commit as its message", async () => {
    const a = args();
    gh.commitFiles.mockImplementationOnce(async ({ onProgress }) => onProgress(1, 2));
    await publishDraft(a);
    expect(a.onStatus).toHaveBeenCalledWith({ kind: "working", message: "Uploading 1 of 2", done: 1, total: 2 });
    gh.commitFiles.mockRejectedValueOnce(new Error("GitHub said 422"));
    expect(await publishDraft(args())).toEqual({ error: "GitHub said 422" });
  });
});
