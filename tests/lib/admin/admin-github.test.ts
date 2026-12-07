import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reply } from "../../backend/fakes";
import { forgetPastedKeys, listDirectory, OLD_KEY_STORES, readFile } from "@/lib/admin/admin-github";

/* The GitHub calls /admin makes (`lib/admin/admin-github.ts`) through the site's pass-through, against a stubbed fetch. */

beforeEach(() => vi.stubGlobal("location", { origin: "https://juliangigola.com" }));
afterEach(() => vi.unstubAllGlobals());

describe("forgetPastedKeys", () => {
  it("clears the admin key and GitHub token an older /admin kept, and nothing else", () => {
    const stored = new Map<string, string>([...OLD_KEY_STORES.map((k) => [k, "secret"] as [string, string]), ["jg-other", "kept"]]);
    vi.stubGlobal("localStorage", { removeItem: (k: string) => stored.delete(k) });
    forgetPastedKeys();
    expect([...stored.keys()]).toEqual(["jg-other"]);
  });
});

describe("listDirectory", () => {
  it("lists only files, and nothing for a missing folder", async () => {
    const fetch = vi.fn(async () =>
      reply([
        { type: "file", path: "public/a.jpg" },
        { type: "dir", path: "public/x" },
      ]),
    );
    vi.stubGlobal("fetch", fetch);
    expect(await listDirectory("t", "public")).toEqual(["public/a.jpg"]);
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe("https://juliangigola.com/api/admin/github/contents/public?ref=main");
    vi.stubGlobal("fetch", async () => reply({ message: "Not Found" }, 404));
    expect(await listDirectory("t", "nope")).toEqual([]);
  });

  it("surfaces GitHub's message on an error", async () => {
    vi.stubGlobal("fetch", async () => reply({ message: "Bad credentials" }, 401));
    await expect(listDirectory("t", "public")).rejects.toThrow("GitHub said 401: Bad credentials");
  });
});

describe("readFile", () => {
  it("decodes GitHub's wrapped base64 as UTF-8", async () => {
    const b64 = Buffer.from("café ♱\n").toString("base64");
    vi.stubGlobal("fetch", async () => reply({ content: `${b64.slice(0, 4)}\n${b64.slice(4)}` }));
    expect(await readFile("t", "content/site.json")).toBe("café ♱\n");
  });

  it("answers null for a file not there yet", async () => {
    vi.stubGlobal("fetch", async () => reply({}, 404));
    expect(await readFile("t", "content/new.json")).toBeNull();
  });
});
