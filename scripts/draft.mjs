/**
 * Saves a Gmail draft on hello@ from a Claude session, with the drafts-only Access service token.
 *
 *   node scripts/draft.mjs draft.json      # { to, subject, text, replyTo?, id?, track? }
 *
 * Reads JG_DRAFT_CLIENT_ID and JG_DRAFT_CLIENT_SECRET from the environment (Windows user variables), never from
 * a file or the command line, and prints only the site's answer. Access checks the pair at the edge (the path
 * is a destination of the /admin Access app) and hands the Worker a signed token, which opens
 * POST /api/leads/draft and a read of the leads at GET /api/admin/leads, nothing else (lib/admin/access.ts).
 * JG_SITE overrides https://juliangigola.com.
 */
import { readFileSync } from "node:fs";

const site = process.env.JG_SITE ?? "https://juliangigola.com";
const id = process.env.JG_DRAFT_CLIENT_ID;
const secret = process.env.JG_DRAFT_CLIENT_SECRET;
const file = process.argv[2];
if (!id || !secret) throw new Error("Set JG_DRAFT_CLIENT_ID and JG_DRAFT_CLIENT_SECRET (docs/admin-access.md, Claude's drafts pass).");
if (!file) throw new Error("Usage: node scripts/draft.mjs draft.json");

const res = await fetch(`${site}/api/leads/draft`, {
  method: "POST",
  redirect: "manual",
  headers: { "content-type": "application/json", "CF-Access-Client-Id": id, "CF-Access-Client-Secret": secret },
  body: readFileSync(file, "utf8"),
});
console.log(res.status, res.status >= 300 && res.status < 400 ? "Access sent a login redirect: the token is not in the app's Service Auth policy." : await res.text());
if (!res.ok) process.exitCode = 1;
