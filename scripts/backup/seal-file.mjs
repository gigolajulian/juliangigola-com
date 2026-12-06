// The backup file format (`scripts/backup/nightly.mjs`, `restore.mjs`): gzip'd JSON sealed with AES-256-GCM.
// Layout: "JGBAK1" (6 bytes) | iv (12) | ciphertext | tag (16). The key is 32 random bytes kept in
// %USERPROFILE%\.jg-backup\key (base64), never in the repo or in Dropbox.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

const MAGIC = Buffer.from("JGBAK1");

/** 32 bytes from the key file's base64, or a thrown error that names the problem, never the key. */
export function keyOf(text) {
  const key = Buffer.from(String(text).trim(), "base64");
  if (key.length !== 32) throw new Error("The backup key must be 32 bytes, base64.");
  return key;
}

export const newKey = () => randomBytes(32).toString("base64");

/** Any JSON value into one sealed file. */
export function seal(value, key) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(MAGIC);
  const body = Buffer.concat([c.update(gzipSync(Buffer.from(JSON.stringify(value)))), c.final()]);
  return Buffer.concat([MAGIC, iv, body, c.getAuthTag()]);
}

/** The value back. Throws on a wrong key, a changed byte or a file that is not a backup. */
export function open(file, key) {
  const buf = Buffer.from(file);
  if (buf.length < 34 || !buf.subarray(0, 6).equals(MAGIC)) throw new Error("Not a juliangigola.com backup file.");
  const d = createDecipheriv("aes-256-gcm", key, buf.subarray(6, 18));
  d.setAAD(MAGIC);
  d.setAuthTag(buf.subarray(buf.length - 16));
  const plain = Buffer.concat([d.update(buf.subarray(18, buf.length - 16)), d.final()]);
  return JSON.parse(gunzipSync(plain).toString("utf8"));
}
