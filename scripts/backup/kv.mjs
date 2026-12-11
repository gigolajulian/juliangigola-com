// The live INBOX namespace through Cloudflare's REST API, with the token wrangler is signed in with
// (`wrangler auth token`). Read only. Shared by `nightly.mjs` and `restore.mjs --verify`.
import { execSync } from "node:child_process";

/** INBOX (wrangler.jsonc): leads, enquiries, galleries, contracts, invoices all live here. */
export const NAMESPACE = "e88c837945d84ec4b4fdb889c09149fe";
const API = "https://api.cloudflare.com/client/v4";

/** wrangler's current token, refreshed by wrangler when it has expired. Never printed. */
export function token() {
  // --prefer-offline skips the registry check that broke on a half-written npm cache (2026-12-11); one retry for any other blip
  const run = () => execSync("npx --yes --prefer-offline wrangler@4 auth token --json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  let out;
  try { out = run(); } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10_000); out = run(); }
  const json = JSON.parse(out.slice(out.indexOf("{")));
  if (!json.token) throw new Error("wrangler gave no token: run `npx wrangler login` once.");
  return json.token;
}

export function client(tok) {
  const call = async (path, init = {}) => {
    const res = await fetch(`${API}${path}`, { ...init, headers: { authorization: `Bearer ${tok}`, "content-type": "application/json", ...init.headers } });
    if (!res.ok) throw new Error(`Cloudflare ${init.method ?? "GET"} ${path.split("?")[0]}: ${res.status}`);
    return res;
  };
  return {
    async account() {
      if (process.env.CLOUDFLARE_ACCOUNT_ID) return process.env.CLOUDFLARE_ACCOUNT_ID;
      const { result } = await (await call("/accounts")).json();
      if (!result?.length) throw new Error("No Cloudflare account for this token.");
      return result[0].id;
    },
    /** Every key: name, expiration (a TTL key) and its list metadata. */
    async keys(acc) {
      const all = [];
      let cursor = "";
      do {
        const j = await (await call(`/accounts/${acc}/storage/kv/namespaces/${NAMESPACE}/keys?limit=1000${cursor ? `&cursor=${cursor}` : ""}`)).json();
        all.push(...j.result);
        cursor = j.result_info?.cursor ?? "";
      } while (cursor);
      return all;
    },
    /** Up to 100 values as text, with metadata. */
    async bulk(acc, names) {
      const j = await (
        await call(`/accounts/${acc}/storage/kv/namespaces/${NAMESPACE}/bulk/get`, {
          method: "POST",
          body: JSON.stringify({ keys: names, type: "text", withMetadata: true }),
        })
      ).json();
      return j.result.values;
    },
    /** One value's raw bytes. */
    async value(acc, name) {
      return Buffer.from(await (await call(`/accounts/${acc}/storage/kv/namespaces/${NAMESPACE}/values/${encodeURIComponent(name)}`)).arrayBuffer());
    },
  };
}

/** A key's group for counts: the text before its first colon. Counts are printed, names never. */
export const prefixOf = (name) => (name.includes(":") ? name.slice(0, name.indexOf(":")) : "(none)");
