"use client";

import * as React from "react";
import Link from "next/link";
import { loadErrorText } from "@/lib/admin/admin-call";
import { picksSheet, proofApi, type ProofRow } from "@/lib/proofs/proof-desk";
import { pacificFormat } from "@/lib/time-zone";
import { useDeskSrc } from "@/components/proofs/desk-src";

/* ── the picks contact sheet ──────────────────────────────────────
 * One gallery's sent selects on a light page, for print or Save as PDF and
 * for the phone: the gallery name, when the selects came in, "N of M
 * picked", then each picked frame in shot order with the number the client
 * saw and its Lightroom file name. Reads the desk's own gallery call and
 * small copies (`/api/proof/gallery`, `/api/proof/img`), so it opens for
 * whoever the desk opens for. Styles: `[data-picks]` in app/styles/admin.css.
 * ─────────────────────────────────────────────────────────────── */

const day = pacificFormat({ month: "short", day: "numeric", year: "numeric" });

function Frame({ url, w, h }: { url: string; w: number; h: number }) {
  const src = useDeskSrc(url);
  const ratio = w && h ? `${w} / ${h}` : "2 / 3";
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- private proof frames, fetched through the admin gate
    <img src={src} alt="" style={{ aspectRatio: ratio }} />
  ) : (
    <div className="picks-blank" style={{ aspectRatio: ratio }} />
  );
}

export function PicksSheet({ token }: { token: string }) {
  const [p, setP] = React.useState<ProofRow | null>(null);
  const [error, setError] = React.useState(token ? "" : "No gallery given.");
  React.useEffect(() => {
    if (!token) return;
    proofApi<{ proof: ProofRow }>({ path: `/gallery?token=${encodeURIComponent(token)}` })
      .then((r) => setP(r.proof))
      .catch((e) => setError(loadErrorText(e)));
  }, [token]);

  if (error || !p)
    return (
      <main className="picks">
        <p className="picks-meta">{error || "Loading…"}</p>
        <p className="picks-meta picks-screen">
          <Link href="/admin/proofs">Back to proofs</Link>
        </p>
      </main>
    );

  const { rows, total } = picksSheet(p);
  // Once delivered the proof copies are gone: the finals' small copies stand in where a pick has one.
  const img = (id: string) => `/api/proof/img?token=${p.token}&id=${encodeURIComponent(id)}${p.deliveredAt ? "&final=1" : ""}`;
  return (
    <main className="picks">
      <header>
        <h1>{p.name}</h1>
        <p className="picks-meta">
          {p.submittedAt ? `Sent ${day.format(new Date(p.submittedAt))}` : "Not sent yet"} · {rows.length} of {total} picked
        </p>
        <p className="picks-meta picks-screen">
          <Link href="/admin/proofs">Back to proofs</Link>
          <button type="button" onClick={() => window.print()}>
            Print or save PDF
          </button>
        </p>
      </header>
      {rows.length ? (
        <ol>
          {rows.map((r) => (
            <li key={r.id}>
              <Frame url={img(r.id)} w={r.w} h={r.h} />
              <span>
                <b>{r.n}</b> {r.file}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="picks-meta">No picks.</p>
      )}
    </main>
  );
}
