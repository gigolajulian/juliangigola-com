"use client";

import * as React from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { type Lead, type LeadSummary } from "@/lib/leads/leads";
import { mailable } from "@/lib/leads/lead-crm";
import {
  shortDate,
  depositOfLead,
  isQuote,
  pageWords,
  usdTrim,
  type Crop,
  type DocState,
  type Invoice,
  type InvoiceDetails,
  type InvoiceFrom,
} from "@/lib/leads/invoice";
import { framed, coverFit } from "@/lib/leads/invoice-photo";
import { deskCall } from "@/lib/leads/lead-desk";

/** A document's chip colour: the loud ones only for what needs him (Overdue), the rest tinted. */
const CHIP: Record<DocState, "neutral" | "blue" | "purple" | "success" | "error"> = {
  Draft: "neutral",
  Sent: "blue",
  "Partly paid": "purple",
  Paid: "success",
  Overdue: "error",
  Invoiced: "neutral",
  Replaced: "neutral",
  Canceled: "neutral",
};

/** A paper's state. One off the table is an outline, so it never reads as a live one. */
export function StateChip({ s, label }: { s: DocState; label: string }) {
  const off = s === "Replaced" || s === "Canceled";
  return <Badge label={label} variant={CHIP[s]} style={off ? { background: "none", color: "var(--color-text-secondary)", boxShadow: "inset 0 0 0 1px color-mix(in srgb, currentColor 60%, transparent)" } : undefined} />;
}

/** The PDF of one invoice or quote. Loaded on the tap, fonts and all. A design B one fetches its sealed photo unless `src` is in hand.
 *  A quote says what deposit books the date: the lead's, else its session's. */
export async function makePdf(inv: Invoice, l: LeadSummary, full: Lead, src?: string) {
  const { from } = await deskCall<{ from: InvoiceFrom | null }>({ path: "/invoice-from" });
  if (!from?.name) throw new Error("Add your details for invoices first.");
  let photo;
  if (inv.b) {
    if (!src) {
      src = (await deskCall<{ photo?: string }>({ path: `/invoice-photo?key=${inv.b.photo}` })).photo;
      if (!src) throw new Error("This invoice's photo is gone.");
    }
    photo = await framed(src, inv.b.crop);
  }
  const { invoicePdf } = await import("@/lib/leads/invoice-pdf");
  return invoicePdf(
    {
      from,
      inv,
      to: { name: l.name, email: mailable(l.email) ? l.email : undefined, phone: full.phone },
      ...(isQuote(inv) ? { deposit: depositOfLead({ ...full, quotes: [inv] }, inv.at) } : {}),
    },
    photo,
  );
}

/** What he can do with the PDF. Nothing here sends. */
export function Deliver({ file, focus }: { file: File; /** It takes the place of the button that was pressed. */ focus?: boolean }) {
  const url = React.useMemo(() => URL.createObjectURL(file), [file]);
  React.useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const link = React.useRef<HTMLAnchorElement>(null);
  React.useEffect(() => {
    if (focus) link.current?.focus();
  }, [focus]);
  const canShare = typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
  return (
    <>
      <a ref={link} href={url} download={file.name} className="pp-b">
        Download PDF
      </a>
      {canShare ? (
        <button type="button" className="pp-b" onClick={() => navigator.share({ files: [file], title: file.name }).catch(() => {})}>
          Share PDF
        </button>
      ) : null}
    </>
  );
}

/* ── design B: the dark invoice with a photo ────────────────────────
 * The only invoice template. It asks for everything on the page and the
 * photo can be reframed to fit. Every field fills the page
 * beside it; the photo is dragged and zoomed inside its column, and the
 * wordmark on it turns light over a dark patch. The PDF is drawn by `layoutB` in
 * lib/leads/invoice-pdf.ts from the same numbers. */

/** The page as the PDF draws it, scaled to its box. Its CSS is the approved prototype's. */
export const PAGE_B_CSS = `
@font-face{font-family:"Archivo B";src:url(/leads-app/invoice/archivo-800-125.ttf) format("truetype");font-weight:800}
.ivb{aspect-ratio:210/297;width:100%;container-type:inline-size;position:relative;overflow:hidden;background:#0D0D0F;color:#EDEDEF;display:grid;grid-template-columns:41% 1fr;font-family:var(--font-display),sans-serif;line-height:1.4}
.ivb .l{font:500 1.55cqw/1.4 var(--font-mono),monospace;letter-spacing:.06em;text-transform:uppercase;color:#7C7F88}
.ivb .sign p{color:inherit}
.ivb .ph{position:relative;overflow:hidden;background:#222;cursor:grab;touch-action:none;user-select:none}
.ivb .ph:active{cursor:grabbing}
.ivb .ph img{position:absolute;max-width:none;pointer-events:none}
.ivb .ph::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(13,13,15,0) 55%,rgba(13,13,15,.85));pointer-events:none}
.ivb .ph:focus-visible{outline:2px solid #A99CF0;outline-offset:-2px}
.ivb .vno{position:absolute;top:5.5cqw;left:4.5cqw;z-index:1;font:900 3.6cqw/.9 var(--font-display);letter-spacing:-.045em}
.ivb .cap{position:absolute;left:4.5cqw;right:4cqw;bottom:5cqw;z-index:1;font:500 1.45cqw/1.6 var(--font-mono);letter-spacing:.06em;text-transform:uppercase;color:rgba(237,237,239,.75)}
.ivb .cap b{display:block;color:#EDEDEF;font-weight:500}
.ivb .col{padding:6cqw 6cqw 5cqw;display:flex;flex-direction:column;min-width:0}
.ivb .hd{display:flex;flex-direction:column;align-items:flex-end;gap:.5cqw}
.ivb .wm{font:900 3.6cqw/.9 var(--font-display);letter-spacing:-.045em}
.ivb .to{margin-top:calc(6cqw*var(--k,1));font-size:2.3cqw;line-height:1.45;font-weight:400}
.ivb .to .l{margin-bottom:1.2cqw}
.ivb .dim{color:#7C7F88}
.ivb .items{margin-top:calc(4cqw*var(--k,1));border-top:1px solid #2A2B30}
.ivb .it{display:flex;justify-content:space-between;gap:3cqw;padding:calc(2.2cqw*var(--k,1)) 0;border-bottom:1px solid #2A2B30;font-size:2.1cqw;font-weight:400}
.ivb .it>span:last-child{font:500 1.95cqw var(--font-mono);white-space:nowrap}
.ivb .it small{display:block;color:#7C7F88;font-size:1.75cqw;margin-top:.5cqw}
.ivb .amount{margin-top:calc(6cqw*var(--k,1))}
.ivb .amount .l{margin-bottom:2.4cqw;color:#A99CF0}
.ivb .k{font:800 10.5cqw/.82 "Archivo B",sans-serif;letter-spacing:-.035em;white-space:nowrap}
.ivb .sub{display:flex;gap:5cqw;margin-top:3.4cqw;font:500 1.6cqw var(--font-mono);letter-spacing:.06em;text-transform:uppercase;color:#7C7F88}
.ivb .sub b{color:#EDEDEF;font-weight:500}
.ivb .sub b.v{color:#A99CF0}
.ivb .pay{margin-top:calc(4.5cqw*var(--k,1));font:500 1.65cqw/1.75 var(--font-mono);color:#B9BBC2}
.ivb .pay .l{margin-bottom:1cqw}
.ivb .pay em{font-style:normal;color:#7C7F88}
.ivb .sign{margin-top:auto;margin-bottom:4.5cqw;display:flex;flex-direction:column;align-items:flex-end;gap:2.6cqw;text-align:right}
.ivb .sign p{font:500 2.05cqw/1.38 var(--font-display);letter-spacing:-.012em}
.ivb .sign i{display:block;font-style:normal;margin-top:1.6cqw;color:#7C7F88}
.ivb .sign .em{margin-top:-1.4cqw;font:500 1.4cqw var(--font-mono);letter-spacing:.04em;color:#7C7F88}
.ivb .wm2{white-space:nowrap;font:900 2.8cqw/1 var(--font-display);letter-spacing:-.045em}
.ivb .ft{display:flex;justify-content:space-between;padding-top:2.5cqw;border-top:1px solid #2A2B30;font:500 1.4cqw var(--font-mono);letter-spacing:.06em;text-transform:uppercase;color:#7C7F88}
`;

type PageBProps = {
  no: string;
  date: string;
  due: string;
  to: InvoiceDetails["to"];
  project: string;
  caption: string;
  note: string[];
  rows: { t: string; sub: string; n: number }[];
  total: number;
  w: ReturnType<typeof pageWords>;
  from: InvoiceFrom | null;
  src: string | null;
  crop: Crop;
  setCrop: React.Dispatch<React.SetStateAction<Crop>>;
  tone: "dark" | "light";
};

export function PageB(p: PageBProps) {
  const ph = React.useRef<HTMLDivElement>(null);
  const [box, setBox] = React.useState({ w: 0, h: 0 });
  const [nat, setNat] = React.useState({ w: 0, h: 0 });
  const drag = React.useRef<{ x: number; y: number; c: Crop } | null>(null);
  const { setCrop } = p;
  React.useEffect(() => {
    const el = ph.current!;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    // Wheel zooms the photo; React's wheel listener is passive and cannot keep the page still.
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      setCrop((c) => ({ ...c, z: Math.min(3, Math.max(1, c.z - e.deltaY * 0.0015)) }));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener("wheel", wheel);
    };
  }, [setCrop]);
  // As the PDF does: draw the gaps in until the bank block clears the note by 4cqw.
  const page = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const el = page.current;
    if (!el) return;
    const pay = el.querySelector(".pay")!,
      sign = el.querySelector(".sign")!,
      clear = el.clientWidth * 0.04;
    for (let k = 1; k >= 0.3; k -= 0.05) {
      el.style.setProperty("--k", String(k));
      if (sign.getBoundingClientRect().top - pay.getBoundingClientRect().bottom >= clear) break;
    }
  });
  const at = nat.w && box.w ? coverFit(nat.w, nat.h, box.w, box.h, p.crop) : null;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const move = (dx: number, dy: number, from: Crop) =>
    at &&
    p.setCrop({
      ...from,
      x: at.w > box.w ? clamp(from.x - dx / (at.w - box.w)) : 0.5,
      y: at.h > box.h ? clamp(from.y - dy / (at.h - box.h)) : 0.5,
    });
  const f = p.from;
  return (
    <div ref={page} className="ivb" aria-label="The invoice page">
      <div
        ref={ph}
        className="ph"
        tabIndex={0}
        role="group"
        aria-label="Photo. Drag or use the arrow keys to move it."
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY, c: p.crop };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d) move(e.clientX - d.x, e.clientY - d.y, d.c);
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 40 : 10,
            k = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
          if (k) {
            e.preventDefault();
            move(k[0], k[1], p.crop);
          }
        }}
      >
        {p.src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={p.src}
            alt=""
            onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            style={at ? { width: at.w, height: at.h, left: at.left, top: at.top } : { visibility: "hidden" }}
          />
        ) : null}
        <span className="vno" style={{ color: p.tone === "dark" ? "#2E2F34" : "#D9DADF" }}>
          Julian Gigola
        </span>
        <div className="cap">
          <b>{p.project}</b>
          {p.caption}
        </div>
      </div>
      <div className="col">
        <div className="hd">
          <span className="wm">{p.w.title}</span>
          <span className="l">#{p.no || "…"}</span>
        </div>
        <div className="to">
          <div className="l">{p.w.to}</div>
          {p.to.name}
          {p.to.company ? (
            <>
              <br />
              {p.to.company}
            </>
          ) : null}
          {p.to.email ? (
            <>
              <br />
              <span className="dim">{p.to.email}</span>
            </>
          ) : null}
        </div>
        <div className="items">
          {p.rows.map((r, i) => (
            <div key={i} className="it">
              <span>
                {r.t}
                {r.sub ? <small>{r.sub}</small> : null}
              </span>
              <span>{usdTrim(r.n)}</span>
            </div>
          ))}
        </div>
        <div className="amount">
          <div className="l">{p.w.total}</div>
          <div className="k">{usdTrim(p.total)}</div>
          <div className="sub">
            <span>
              Issued <b>{p.date ? shortDate(p.date) : ""}</b>
            </span>
            <span>
              {p.w.due}
              <b className="v">{p.due ? shortDate(p.due, true) : ""}</b>
            </span>
          </div>
        </div>
        {/* A quote says what books the date where an invoice has the bank, as the PDF does. */}
        <div className="pay">
          {p.w.book ? (
            <>
              <div className="l">To book</div>
              {p.w.book[0]}
              <br />
              {p.w.book[1]}
            </>
          ) : (
            <>
              <div className="l">Bank transfer</div>
              {f?.bank}
              <br />
              {f?.routing ? `Routing ${f.routing}` : null}
              <br />
              {f?.account ? `Account ${f.account}` : null}
              <br />
              <em>{f?.late}</em>
            </>
          )}
        </div>
        <div className="sign">
          <p>
            {p.note.filter(Boolean).map((n, i) => (
              <React.Fragment key={i}>
                {i ? <br /> : null}
                {n}
              </React.Fragment>
            ))}
            <i>Cheers,</i>
          </p>
          <span className="wm2">Julian Gigola</span>
          <span className="em">hello@juliangigola.com</span>
        </div>
        <div className="ft">
          <span>juliangigola.com</span>
          <span>{f?.tax ? `Tax ${f.tax}` : ""}</span>
        </div>
      </div>
    </div>
  );
}
