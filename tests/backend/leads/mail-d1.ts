import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { MailDb } from "@/lib/leads/reply/store";

/* D1 for the reply desk tests: node:sqlite with the real jg-mail migration. */

type Row = Record<string, unknown>;
type Sqlite = {
  exec(sql: string): void;
  prepare(sql: string): { run(...v: unknown[]): unknown; all(...v: unknown[]): Row[]; get(...v: unknown[]): Row | undefined };
};
// node:sqlite (Node 22.5+) is not in this repo's @types/node yet.
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: new (path: string) => Sqlite };

/** D1's shape over node:sqlite, with the real migration applied. */
export function d1(): MailDb & { raw: Sqlite } {
  const raw = new DatabaseSync(":memory:");
  for (const f of ["0001_reply_desk.sql", "0002_reply_cursor.sql", "0003_contacts.sql"]) raw.exec(readFileSync(`migrations/jg-mail/${f}`, "utf8"));
  return {
    raw,
    prepare: (sql) => ({
      bind: (...v) => {
        const st = raw.prepare(sql);
                return {
          // D1 reports changed rows under `meta`.
          run: async () => ({ meta: { changes: Number((st.run(...v) as { changes: number | bigint }).changes) } }),
          all: async <T>() => ({ results: st.all(...v) as T[] }),
          first: async <T>() => (st.get(...v) as T | undefined) ?? null,
        };
      },
    }),
  };
}

