"use client";

/* ── comp cards at the foot of a delivery ─────────────────────────
 * Julian's ready cards as PDFs, and a builder: pick a layout, tap a photo
 * on the card to swap it for another final, change email and Instagram,
 * take the credit or the date off, download. The preview draws the same
 * layout numbers the PDF does (`lib/proofs/comp-card.ts`), as SVG.
 * Mock approved by Julian 2026-12-12 ("build and incorporate into the gallery").
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import {
  LAYOUTS,
  LAYOUT_KEYS,
  MAX_FIELD,
  sides,
  sizeLabel,
  textOf,
  uses,
  type CompData,
  type CompOpts,
  type Layout,
  type LayoutKey,
} from "@/lib/proofs/comp-card";
import { compJpeg } from "@/lib/proofs/comp-card-jpeg";

type Photo = { id: string; v: number; file: string };
export type CompProps = { id: string; comp: CompData & { picks: Record<LayoutKey, string[]> }; finals: Photo[] };

const ANCHOR = { l: "start", r: "end", c: "middle" } as const;

function Card({
  k,
  page,
  picks,
  data,
  o,
  src,
  active,
  onSlot,
}: {
  k: LayoutKey;
  page: number;
  picks: string[];
  data: CompData;
  o: CompOpts;
  src: (id: string) => string;
  active?: number | null;
  /** Unset: a picture only, no photo buttons (the ready cards). */
  onSlot?: (i: number, el: HTMLButtonElement) => void;
}) {
  const l = LAYOUTS[k] as Layout;
  const [W, H] = l.size;
  // Slot numbers run across the pages, front first, as the PDF fills them.
  const before = l.pages
    .slice(0, page)
    .flat()
    .filter((e) => e.t === "p").length;
  let n = before;
  const els = l.pages[page];
  return (
    <div className="cc-pg" style={{ aspectRatio: `${W} / ${H}` }}>
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <rect width={W} height={H} fill={l.bg ?? "#fff"} />
        {els.map((e, j) => {
          if (e.t === "p") {
            const id = picks[n++];
            return <image key={j} href={src(id)} x={e.x} y={e.y} width={e.w} height={e.h} preserveAspectRatio="xMidYMid slice" />;
          }
          const t = textOf(e, data, o);
          return t ? (
            <text
              key={j}
              x={e.x}
              y={e.y}
              fontSize={e.s}
              fontWeight={e.wt}
              fill={e.c}
              textAnchor={ANCHOR[e.a]}
              style={{ fontFamily: e.f === "d" ? "var(--font-display)" : "var(--font-mono)", letterSpacing: `${e.tr}em` }}
            >
              {t}
            </text>
          ) : null;
        })}
      </svg>
      {onSlot &&
        els
          .filter((e) => e.t === "p")
          .map((e, j) => {
            const i = before + j;
            return (
              <button
                key={i}
                type="button"
                className="cc-slot"
                data-on={active === i || undefined}
                style={{
                  left: `${(e.x / W) * 100}%`,
                  top: `${(e.y / H) * 100}%`,
                  width: `${(e.w / W) * 100}%`,
                  height: `${(e.h / H) * 100}%`,
                }}
                aria-label={`Change photo ${i + 1}`}
                onClick={(ev) => onSlot(i, ev.currentTarget)}
              />
            );
          })}
    </div>
  );
}

/** Saves a blob under a file name, as a download. */
function saveAs(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
const failed = (r: Response) => new Error(r.status === 429 ? "Too many downloads. Wait a minute." : "That didn't work. Try again.");
const nameOf = (r: Response) => /filename\*=UTF-8''([^;]+)/.exec(r.headers.get("content-disposition") ?? "")?.[1];

/** Julian's six cards, between the photos and the builder: each as a PDF, and each side as a 300 dpi JPEG (Julian, 2026-12-12). */
export function CompReady({ id, comp, finals }: CompProps) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const [err, setErr] = React.useState("");
  const v = React.useMemo(() => new Map(finals.map((f) => [f.id, f.v])), [finals]);
  const src = (w: "800" | "2000") => (fid: string) => `/delivery/${id}/f/${fid}?v=${v.get(fid) ?? 0}${w === "800" ? "&w=800" : ""}`;
  const o: CompOpts = { email: comp.email, ig: comp.ig, credit: true, date: true };
  const who = comp.name.toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
  const run = async (key: string, f: () => Promise<void>) => {
    setBusy(key);
    setErr("");
    try {
      await f();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(null);
    }
  };
  const pdf = (k: LayoutKey) =>
    run(`${k}pdf`, async () => {
      const r = await fetch(`/delivery/${id}/comp/${k}`);
      if (!r.ok) throw failed(r);
      const name = nameOf(r);
      saveAs(await r.blob(), name ? decodeURIComponent(name) : `${who} comp card ${k}.pdf`);
    });
  const jpeg = (k: LayoutKey, page: number) =>
    run(`${k}${page}`, async () => {
      const side = sides(k) === 1 ? "" : page ? " back" : " front";
      saveAs(await compJpeg(k, page, comp.picks[k], comp, o, src("2000")), `${who} comp card ${k}${side}.jpg`);
    });
  return (
    <section className="cc ccm" aria-labelledby="ccm-h">
      <h2 id="ccm-h">Your comp cards.</h2>
      <p className="proof-mu">Made from your photos. Download a PDF for print, or a JPEG of each side.</p>
      <ul className="ccm-grid">
        {comp.ready.map((k) => {
          const l = LAYOUTS[k] as Layout;
          const shape = sides(k) === 2 ? "two" : l.size[0] > l.size[1] ? "wide" : "tall";
          return (
            <li key={k}>
              <div className="ccm-pages" data-shape={shape}>
                {l.pages.map((_, i) => (
                  <Card key={i} k={k} page={i} picks={comp.picks[k]} data={comp} o={o} src={src("800")} />
                ))}
              </div>
              <p className="proof-lab">
                {k} · {l.label} · {sizeLabel(k)}
              </p>
              <div className="ccm-dl">
                <button type="button" className="proof-btn ghost" disabled={!!busy} onClick={() => pdf(k)}>
                  {busy === `${k}pdf` ? "…" : "PDF"}
                </button>
                {shape === "two" ? (
                  <span className="ccm-j" aria-hidden="true">
                    JPEG:
                  </span>
                ) : null}
                {l.pages.map((_, i) => {
                  const side = shape === "two" ? (i ? "Back" : "Front") : "JPEG";
                  return (
                    <button
                      key={i}
                      type="button"
                      className="proof-btn ghost"
                      disabled={!!busy}
                      aria-label={shape === "two" ? `JPEG ${side.toLowerCase()}` : undefined}
                      onClick={() => jpeg(k, i)}
                    >
                      {busy === `${k}${i}` ? "…" : side}
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
      {err ? (
        <p className="proof-err" role="alert">
          {err}
        </p>
      ) : null}
    </section>
  );
}

export function CompCards({ id, comp, finals }: CompProps) {
  const fresh = (): CompOpts => ({ email: comp.email, ig: comp.ig, credit: true, date: true });
  const [k, setK] = React.useState<LayoutKey>(comp.ready[0] ?? "A");
  const [picks, setPicks] = React.useState(comp.picks);
  const [o, setO] = React.useState<CompOpts>(fresh);
  const [slot, setSlot] = React.useState<number | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  const sheet = React.useRef<HTMLDialogElement>(null);
  const back = React.useRef<HTMLButtonElement | null>(null);
  const v = React.useMemo(() => new Map(finals.map((f) => [f.id, f.v])), [finals]);
  const src = (fid: string) => `/delivery/${id}/f/${fid}?v=${v.get(fid) ?? 0}&w=800`;
  const l = LAYOUTS[k] as Layout;
  const mine = picks[k];
  const same = mine.every((f, i) => f === comp.picks[k][i]) && o.email === comp.email && o.ig === comp.ig && o.credit && o.date;
  const changed = LAYOUT_KEYS.some((x) => picks[x].some((f, i) => f !== comp.picks[x][i])) || !same;

  const openSlot = (i: number, el: HTMLButtonElement) => {
    back.current = el;
    setSlot(i);
    sheet.current?.showModal();
  };
  const closeSlot = () => sheet.current?.close();
  const choose = (fid: string) => {
    if (slot === null) return;
    setPicks((p) => ({ ...p, [k]: p[k].map((f, i) => (i === slot ? fid : f)) }));
    closeSlot();
  };

  // One path for every download: a 429 or 503 shows as a line here, never saved as a "PDF".
  const download = async (x: LayoutKey, init?: RequestInit) => {
    setBusy(true);
    setErr("");
    try {
      const r = await fetch(`/delivery/${id}/comp/${x}`, init);
      if (!r.ok) throw failed(r);
      const name = nameOf(r);
      saveAs(await r.blob(), name ? decodeURIComponent(name) : `comp card ${x}.pdf`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    download(
      k,
      same ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ photos: mine, ...o }) },
    );

  const field = (key: "email" | "ig", label: string, type: string) => (
    <label className="cc-fld">
      <span className="proof-lab">{label}</span>
      <input
        type={type}
        value={o[key]}
        maxLength={MAX_FIELD}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setO((x) => ({ ...x, [key]: e.target.value }))}
      />
    </label>
  );
  const toggle = (key: "credit" | "date", label: string) => (
    <label className="cc-chk">
      <input type="checkbox" checked={o[key]} onChange={(e) => setO((x) => ({ ...x, [key]: e.target.checked }))} />
      {label}
    </label>
  );

  return (
    <section className="cc" aria-labelledby="cc-h">
      <h2 id="cc-h">Your comp card.</h2>
      <p className="proof-mu">Ready to print as it is. To make it yours:</p>
      <ol className="cc-steps">
        <li>Pick a layout.</li>
        <li>Tap a photo on the card to swap it.</li>
        <li>Download the PDF.</li>
      </ol>
      <div className="cc-lay">
        <div className="cc-grp cc-pick">
          <div className="cc-keys" role="group" aria-label="Layout">
            {LAYOUT_KEYS.map((x) => {
              const [w, h] = LAYOUTS[x].size;
              return (
                <button key={x} type="button" aria-pressed={x === k} aria-label={`${x}, ${LAYOUTS[x].label}`} onClick={() => setK(x)}>
                  <span className="cc-shape" aria-hidden="true">
                    {LAYOUTS[x].pages.map((_, i) => (
                      <i key={i} style={{ aspectRatio: `${w} / ${h}` }} />
                    ))}
                  </span>
                  {x}
                </button>
              );
            })}
          </div>
          <p className="cc-what">
            {l.label} · {sides(k) === 1 ? "one page" : "two-sided"} · {sizeLabel(k)}
          </p>
        </div>
        <div className="cc-pages" data-one={sides(k) === 1 || undefined}>
          {l.pages.map((_, i) => (
            <figure key={`${k}${i}`} className="cc-side" data-wide={l.size[0] > l.size[1] || undefined}>
              <Card k={k} page={i} picks={mine} data={comp} o={o} src={src} active={slot} onSlot={openSlot} />
              <figcaption>{sides(k) === 1 ? "One page" : i ? "Back" : "Front"}</figcaption>
            </figure>
          ))}
        </div>
        <div className="cc-panel">
          <div className="cc-grp">
            {field("email", "Email", "email")}
            {field("ig", "Instagram", "text")}
            {uses(k, "credit") ? toggle("credit", "Photo credit") : null}
            {uses(k, "date") ? toggle("date", "Date") : null}
          </div>
          <div className="cc-grp">
            <button type="button" className="proof-btn" disabled={busy} onClick={save}>
              {busy ? "Making the PDF…" : "Download PDF"}
            </button>
            {err ? (
              <p className="proof-err" role="alert">
                {err}
              </p>
            ) : null}
            {changed ? (
              <button
                type="button"
                className="cc-reset"
                onClick={() => {
                  setPicks(comp.picks);
                  setO(fresh());
                }}
              >
                Back to Julian&rsquo;s picks
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <dialog
        ref={sheet}
        className="cc-sheet"
        aria-label={slot === null ? "Pick a photo" : `Photo ${slot + 1}`}
        onClose={() => {
          setSlot(null);
          back.current?.focus();
        }}
        onClick={(e) => e.target === e.currentTarget && closeSlot()}
      >
        {/* one wrapper fills the sheet, so only a tap on the backdrop closes it */}
        <div className="cc-in">
          <div className="cc-sh">
            <p className="proof-lab">{slot === null ? "" : `Photo ${slot + 1}`}</p>
            <button type="button" className="cc-reset" onClick={closeSlot}>
              Close
            </button>
          </div>
          <div className="cc-grid">
            {finals.map((f, n) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={slot !== null && mine[slot] === f.id}
                aria-label={`Photo ${n + 1} of ${finals.length}`}
                onClick={() => choose(f.id)}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- private finals from the Worker, not the image CDN */}
                <img src={src(f.id)} alt="" loading="lazy" draggable={false} />
              </button>
            ))}
          </div>
        </div>
      </dialog>
    </section>
  );
}
