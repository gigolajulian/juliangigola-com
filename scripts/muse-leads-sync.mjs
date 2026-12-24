/**
 * Posts each new Muse Instagram file to the Leads desk as suggestions (never leads). Julian ticks them in
 * /admin/leads, "Suggested from Instagram" (lib/leads/dm-suggest.ts).
 *
 *   node scripts/muse-leads-sync.mjs [folder]    # default D:\Dropbox\MUSE
 *
 * Muse writes from-muse-leads-sync-<day>.json on Monday and Thursday at 6 pm PT, and sometimes
 * from-muse-leads-deal-<day>.json ([{ id, ig, deal }]), posted to /api/admin/dm-deal: it sets paid or collab on leads that
 * already exist, by handle, never creates one. A deal file whose handles are not leads yet (still waiting in the pick
 * list) is posted again on each run for 14 days; the site changes nothing twice. A file is read and posted once:
 * its name, size and modified time are kept in %USERPROFILE%\.claude\muse-leads-sync.json. The site holds nothing
 * twice, so a retry or a rerun is safe. Auth is the drafts Access token (JG_DRAFT_CLIENT_ID / JG_DRAFT_CLIENT_SECRET
 * in the Windows user variables), never printed. JG_SITE overrides https://juliangigola.com. FLOW: automation id
 * `muse-leads-sync`, reported through FLOW's CLI when it is there (skipped when it is not).
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const site = process.env.JG_SITE ?? "https://juliangigola.com";
const id = process.env.JG_DRAFT_CLIENT_ID;
const secret = process.env.JG_DRAFT_CLIENT_SECRET;
const dir = process.argv[2] ?? "D:\\Dropbox\\MUSE";
const stateFile = join(homedir(), ".claude", "muse-leads-sync.json");
const flowCli = "C:\\Users\\Julian\\Documents\\Claude\\Projects\\FLOW\\flow.js";
/** Items per POST: the Worker does a few KV reads per person. */
const CHUNK = 10;

const flow = (...a) => {
  if (!existsSync(flowCli)) return;
  try {
    execFileSync("node", [flowCli, ...a], { stdio: "ignore" });
  } catch {}
};
const fail = (why) => {
  flow("fail", "muse-leads-sync", why);
  console.error(why);
  process.exit(1);
};

if (!id || !secret) fail("Set JG_DRAFT_CLIENT_ID and JG_DRAFT_CLIENT_SECRET (docs/admin-access.md, Claude's drafts pass).");
if (!existsSync(dir)) fail(`No folder ${dir}.`);

const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : {};
const stamp = (f) => {
  const s = statSync(join(dir, f));
  return `${s.size}:${Math.floor(s.mtimeMs)}`;
};
const DEAL = /^from-muse-leads-deal-.+\.json$/;
const fresh = readdirSync(dir)
  .filter((f) => (/^from-muse-leads-sync-.+\.json$/.test(f) || DEAL.test(f)) && state[f] !== stamp(f))
  // Sync files first: the people a deal file names may only just have been suggested.
  .sort((a, b) => Number(DEAL.test(a)) - Number(DEAL.test(b)) || a.localeCompare(b));
if (!fresh.length) {
  console.log("No new Muse files.");
  process.exit(0);
}

flow("start", "muse-leads-sync");
const post = async (items, path = "dm-suggest") => {
  const res = await fetch(`${site}/api/admin/${path}`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/json", "CF-Access-Client-Id": id, "CF-Access-Client-Secret": secret },
    body: JSON.stringify({ items }),
  });
  if (!res.ok) throw new Error(res.status >= 300 && res.status < 400 ? "Access sent a login redirect: the token is not in the app's Service Auth policy." : `The site answered ${res.status}.`);
  return res.json();
};

let held = 0;
for (const f of fresh) {
  let list;
  try {
    list = JSON.parse(readFileSync(join(dir, f), "utf8"));
    if (!Array.isArray(list)) throw new Error("not a list");
  } catch {
    fail(`${f} is not a JSON list.`);
  }
  let open = false;
  try {
    if (DEAL.test(f)) {
      const r = await post(list, "dm-deal");
      open = r.unknown > 0 && Date.now() - statSync(join(dir, f)).mtimeMs < 14 * 864e5;
      console.log(`${f}: ${r.set} set, ${r.same} same, ${r.kept} kept, ${r.unknown} not leads yet.`);
    } else for (let i = 0; i < list.length; i += CHUNK) held += (await post(list.slice(i, i + CHUNK))).held;
  } catch (e) {
    fail(`${f}: ${e.message}`);
  }
  if (open) continue;
  state[f] = stamp(f);
  mkdirSync(dirname(stateFile), { recursive: true });
  writeFileSync(stateFile, JSON.stringify(state, null, 1), "utf8");
  if (!DEAL.test(f)) console.log(`${f}: ${list.length} people sent.`);
}
flow("ok", "muse-leads-sync", `${held} suggested`);
