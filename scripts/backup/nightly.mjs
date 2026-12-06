// Nightly backup of the site's own records (leads, enquiries, galleries, contracts, invoices: the INBOX KV
// namespace) into one encrypted file in Dropbox. Read only on Cloudflare. Run by the "JG site backup" task
// (`install.ps1`), or by hand:
//
//   node scripts/backup/nightly.mjs            writes D:\Dropbox\JG BACKUPS\juliangigola.com\juliangigola-<day>-<time>.jgbak
//   node scripts/backup/nightly.mjs --dry      counts only, writes nothing
//
// Left out: keys with a TTL (caches, rate limits, one-time codes) and `ref:` keys (the pictures people attach to an
// enquiry, binary and large). Not covered at all: R2 (gallery and delivery photos, whose originals are in Lightroom)
// and the booking Durable Object (its bookings are also leads and Inbox rows here). Nothing is ever pruned.
// Restore: `restore.mjs`. Prints counts per key prefix and the file size, never a key name or a value.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { client, NAMESPACE, prefixOf, token } from "./kv.mjs";
import { keyOf, newKey, seal } from "./seal-file.mjs";

const OUT = process.env.JG_BACKUP_DIR || "D:\\Dropbox\\JG BACKUPS\\juliangigola.com";
const KEY_FILE = join(homedir(), ".jg-backup", "key");
const SKIP = new Set(["ref"]);
const dry = process.argv.includes("--dry");

// FLOW (the tray app) shows the run as cloudflare, then dropbox. Silent where FLOW is not installed, and on --dry.
const FLOW = join(homedir(), "Documents", "Claude", "Projects", "FLOW", "flow.js");
const flow = (...a) => (dry || !existsSync(FLOW) ? 0 : (spawnSync(process.execPath, [FLOW, ...a], { stdio: "ignore" }).status ?? 0));
if (flow("can", "site-backup") === 1) process.exit(0);
flow("start", "site-backup");
const failed = (e) => {
  flow("fail", "site-backup", String(e?.message ?? e).slice(0, 140));
  console.error(e?.message ?? e);
  process.exit(1);
};
process.on("uncaughtException", failed);
process.on("unhandledRejection", failed);

function backupKey() {
  if (!existsSync(KEY_FILE)) {
    mkdirSync(join(homedir(), ".jg-backup"), { recursive: true });
    writeFileSync(KEY_FILE, newKey(), { flag: "wx" });
    console.log(`New backup key made at ${KEY_FILE}. Copy it into your password manager: without it no backup opens.`);
  }
  return keyOf(readFileSync(KEY_FILE, "utf8"));
}

flow("step", "site-backup", "1", "Reading the site's records");
const cf = client(token());
const acc = await cf.account();
const listed = await cf.keys(acc);
const keep = listed.filter((k) => !k.expiration && !SKIP.has(prefixOf(k.name)));
if (!keep.length) throw new Error(`No keys to back up (${listed.length} listed). Refusing to write an empty backup.`);

const entries = [];
for (let i = 0; i < keep.length; i += 100) {
  const batch = keep.slice(i, i + 100);
  const values = await cf.bulk(
    acc,
    batch.map((k) => k.name),
  );
  for (const k of batch) {
    const v = values[k.name];
    const value = v && typeof v === "object" && "value" in v ? v.value : v;
    if (value == null) continue; // deleted between the list and the read
    entries.push({ key: k.name, value, ...(k.metadata ? { metadata: k.metadata } : {}) });
  }
}
if (!entries.length) throw new Error("Every value came back empty. Refusing to write an empty backup.");

const counts = {};
for (const e of entries) counts[prefixOf(e.key)] = (counts[prefixOf(e.key)] ?? 0) + 1;
const skipped = listed.length - keep.length;
const at = new Date();
const archive = { v: 1, site: "juliangigola.com", namespace: NAMESPACE, at: at.toISOString(), counts, entries };

console.log(`${entries.length} records (${skipped} TTL or ref: keys left out):`);
for (const [p, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) console.log(`  ${p.padEnd(16)} ${n}`);
if (dry) process.exit(0);

flow("step", "site-backup", "2", "Writing the encrypted file");
const file = seal(archive, backupKey());
const stamp = at.toLocaleString("sv-SE", { timeZone: "America/Los_Angeles" }).slice(0, 16).replace(" ", "-").replace(":", "");
mkdirSync(OUT, { recursive: true });
const path = join(OUT, `juliangigola-${stamp}.jgbak`);
writeFileSync(path, file, { flag: "wx" });
console.log(`Wrote ${path} (${(file.length / 1024).toFixed(1)} KB).`);
flow("ok", "site-backup", `${entries.length} records, ${(file.length / 1024).toFixed(0)} KB`);
