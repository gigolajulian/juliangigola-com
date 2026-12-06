// Open a nightly backup (`nightly.mjs`) and get records back into the INBOX KV namespace.
//
//   node scripts/backup/restore.mjs <file.jgbak>                        counts per prefix and the backup's time
//   node scripts/backup/restore.mjs <file.jgbak> --only <key|prefix:>   writes restore.json (in the temp folder,
//                                                                         or --out <dir>) for just those records
//   node scripts/backup/restore.mjs <file.jgbak> --all                  the same for every record
//   node scripts/backup/restore.mjs <file.jgbak> --verify <key>         compares one record with the live one (match / differs)
//
// Then, from the repo: npx wrangler kv bulk put <restore.json> --namespace-id <id printed> --remote
// That overwrites those keys on the live site. restore.json is plain text: delete it once done.
// Needs the backup key (%USERPROFILE%\.jg-backup\key, or JG_BACKUP_KEY_FILE). Leads and galleries inside
// are also sealed with the Worker's LEADS_KEY, so a restored record opens only where that key is set.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { open, keyOf } from "./seal-file.mjs";

const [file, ...rest] = process.argv.slice(2);
if (!file) throw new Error("Usage: node scripts/backup/restore.mjs <file.jgbak> [--only <key|prefix:>] [--all] [--verify <key>] [--out <dir>]");
const arg = (f) => (rest.includes(f) ? rest[rest.indexOf(f) + 1] : undefined);
const keyFile = process.env.JG_BACKUP_KEY_FILE || join(homedir(), ".jg-backup", "key");
const archive = open(readFileSync(file), keyOf(readFileSync(keyFile, "utf8")));
console.log(`Backup of ${archive.site} at ${archive.at}: ${archive.entries.length} records.`);

const verify = arg("--verify");
if (verify) {
  const { client, token } = await import("./kv.mjs");
  const e = archive.entries.find((x) => x.key === verify);
  if (!e) throw new Error("That key is not in this backup.");
  const cf = client(token());
  const live = await cf.value(await cf.account(), verify);
  const h = (b) => createHash("sha256").update(b).digest("hex");
  console.log(h(Buffer.from(e.value, "utf8")) === h(live) ? "match: the backup holds the live value" : "differs: the live value changed since the backup");
  process.exit(0);
}

const only = arg("--only");
if (!only && !rest.includes("--all")) {
  for (const [p, n] of Object.entries(archive.counts)) console.log(`  ${p.padEnd(16)} ${n}`);
  process.exit(0);
}
const picked = archive.entries.filter((e) => !only || (only.endsWith(":") ? e.key.startsWith(only) : e.key === only));
if (!picked.length) throw new Error("Nothing in this backup matches.");
const out = join(arg("--out") ?? tmpdir(), "restore.json");
writeFileSync(out, JSON.stringify(picked));
console.log(`${picked.length} records in ${out}`);
console.log(`Put them back: npx wrangler kv bulk put "${out}" --namespace-id ${archive.namespace} --remote`);
