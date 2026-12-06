import { describe, expect, it } from "vitest";
import { keyOf, newKey, open, seal } from "../../scripts/backup/seal-file.mjs";

/* The nightly backup file (`scripts/backup/seal-file.mjs`): what goes in comes back, with the right key only,
   and nothing readable sits in the file. 2026-12-06. */

describe("backup file", () => {
  const key = keyOf(newKey());
  const archive = { v: 1, entries: [{ key: "msg:1", value: "maya@example.com wrote", metadata: { email: "maya@example.com" } }] };

  it("round trips", () => {
    expect(open(seal(archive, key), key)).toEqual(archive);
  });

  it("holds no readable name, value or address", () => {
    const text = seal(archive, key).toString("latin1");
    for (const s of ["msg:1", "maya@example.com", "wrote"]) expect(text).not.toContain(s);
  });

  it("refuses a wrong key, a changed byte and a file that is not a backup", () => {
    const file = seal(archive, key);
    expect(() => open(file, keyOf(newKey()))).toThrow();
    const bent = Buffer.from(file);
    bent[30] ^= 1;
    expect(() => open(bent, key)).toThrow();
    expect(() => open(Buffer.from("not a backup at all, not even close"), key)).toThrow(/Not a juliangigola.com backup/);
  });

  it("takes only a 32-byte key", () => {
    expect(() => keyOf("c2hvcnQ=")).toThrow(/32 bytes/);
  });
});
