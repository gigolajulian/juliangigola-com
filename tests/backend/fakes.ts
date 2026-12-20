/* Stand-ins for the Worker's bindings, for the backend suite.
 *
 * Only what the routes call: KV's get, getWithMetadata, put, delete and
 * list (prefix, metadata, sorted keys, as KV lists them), and the email
 * binding's send. Each fake keeps what it was asked, so a test can check
 * the writes as well as the answer. */

import { byCodeUnit } from "@/lib/utils";
import { sealer } from "@/lib/seal";

type Entry = { value: string | ArrayBuffer; metadata?: unknown; ttl?: number };

export class FakeKV {
  data = new Map<string, Entry>();
  puts: string[] = [];
  /** Set to make every call throw, as a KV outage would. */
  broken = false;

  private check() {
    if (this.broken) throw new Error("KV is down");
  }

  async get(key: string, type?: string) {
    this.check();
    const e = this.data.get(key);
    if (!e) return null;
    if (type === "arrayBuffer") return e.value;
    const text = typeof e.value === "string" ? e.value : new TextDecoder().decode(e.value);
    return type === "json" ? JSON.parse(text) : text;
  }

  async getWithMetadata(key: string, type?: string) {
    this.check();
    const e = this.data.get(key);
    return { value: e ? await this.get(key, type) : null, metadata: e?.metadata ?? null };
  }

  async put(key: string, value: string | ArrayBuffer, opts: { metadata?: unknown; expirationTtl?: number } = {}) {
    this.check();
    this.puts.push(key);
    this.data.set(key, { value, metadata: opts.metadata, ttl: opts.expirationTtl });
  }

  async delete(key: string) {
    this.check();
    this.data.delete(key);
  }

  async list({ prefix = "", limit = 1000, cursor }: { prefix?: string; limit?: number; cursor?: string } = {}) {
    this.check();
    const names = [...this.data.keys()].filter((k) => k.startsWith(prefix)).sort(byCodeUnit);
    // As KV pages a long list: the cursor here is where the next page starts.
    const from = cursor ? Number(cursor) : 0;
    const page = names.slice(from, from + limit);
    const complete = from + limit >= names.length;
    return {
      keys: page.map((name) => ({ name, metadata: this.data.get(name)!.metadata })),
      list_complete: complete,
      ...(complete ? {} : { cursor: String(from + limit) }),
    };
  }

  json(key: string) {
    const v = this.data.get(key)?.value;
    return typeof v === "string" ? JSON.parse(v) : undefined;
  }

  /** A `msg:` row opened: sealed under the tests' LEADS_KEY (lib/leads/inbox-store.ts), or plain from before. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async row(key: string): Promise<any> {
    const v = this.data.get(key)?.value;
    // Not through lib/leads/inbox-store: it imports lib/kv, whose @opennextjs/cloudflare mock imports this file.
    if (typeof v !== "string") return undefined;
    return v.trimStart().startsWith("{") ? JSON.parse(v) : (await sealer(LEADS_KEY))!.open(v);
  }

  /** A `msg:` row's summary, opened from its sealed metadata. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async summaryOf(key: string): Promise<any> {
    const m = this.data.get(key)?.metadata as { s?: string } | undefined;
    return m?.s ? (await sealer(LEADS_KEY))!.open(m.s) : undefined;
  }
}

export class FakeEmail {
  sent: Record<string, unknown>[] = [];
  broken = false;
  async send(msg: Record<string, unknown>) {
    if (this.broken) throw new Error("destination not verified");
    this.sent.push(msg);
  }
}

/** A rate limiter that lets every address through and refuses every per-target key (`kind:t:...`), logging each key. */
export const refusesTargets = () => {
  const keys: string[] = [];
  return { keys, limit: async ({ key }: { key: string }) => ({ success: (keys.push(key), !key.includes(":t:")) }) };
};

/** A Response for a mocked fetch. */
export const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });

/** A token in the shape GitHub issues, unique per call so the vouch cache
    (five minutes, module-wide) never answers for another test. */
let n = 0;
export const githubToken = () => `ghp_${"t".repeat(30)}${String(++n).padStart(6, "0")}`;

/** The scope header GitHub sends back for a classic token that may push. */
export const SCOPED = { "x-oauth-scopes": "repo" };

/** A LEADS_KEY for tests: 32 bytes, base64. */
export const LEADS_KEY = btoa("k".repeat(32));

/** A person's lead as the desk would open it (sealed in KV, `lib/seal.ts`). */
export async function leadOf(kv: FakeKV, email: string) {
  const { sealer } = await import("@/lib/seal");
  const s = await sealer(LEADS_KEY)!;
  const raw = await kv.get(`lead:${await s.id(email)}`);
  return typeof raw === "string" ? s.open<import("@/lib/leads/leads").Lead>(raw) : undefined;
}

/** A Durable Object's storage, as `lib/lock/store.ts` types it. */
export class FakeStore {
  data = new Map<string, unknown>();
  async get<T>(key: string) {
    return structuredClone(this.data.get(key)) as T | undefined;
  }
  async put(key: string, value: unknown) {
    this.data.set(key, structuredClone(value));
  }
  async list<T>({ prefix }: { prefix: string }) {
    return new Map([...this.data].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, structuredClone(v) as T]));
  }
}

/** The `BOOKING_LOCK` binding: one object, reached by fetch as in the Worker. */
export const fakeLock = (lock: { fetch(r: Request): Promise<Response> }) => ({
  idFromName: (name: string) => name,
  get: () => ({ fetch: (url: string, init: RequestInit) => lock.fetch(new Request(url, init)) }),
});

/** The inbox key the backend tests sign in with. */
export const TEST_ACCESS = "inbox-key-for-tests";
/** A Google OAuth secret in the shape `GCAL_OAUTH` holds. */
export const GOOGLE_OAUTH = JSON.stringify({ client_id: "a", client_secret: "b", refresh_token: "c" });

/** The `@opennextjs/cloudflare` module for vi.mock: env read from the test's
 * hoisted ctx on every call, so a beforeEach can swap it.
 * `vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx))` */
export const cloudflareMock = (ctx: { env: unknown; cf?: unknown }, waitUntil?: (p: Promise<unknown>) => unknown) => ({
  getCloudflareContext: async () => ({ env: ctx.env, cf: ctx.cf, ...(waitUntil && { ctx: { waitUntil } }) }),
});
