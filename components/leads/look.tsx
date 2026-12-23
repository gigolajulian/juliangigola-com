"use client";

/* ── the parts of the desk's new look (lib/flags/leadlook.ts) ─────
 * Thin rings, small round controls, one quiet column. `Pill` is Astryx's Button with that shape; `Fold` a section that opens and
 * shuts and is remembered for the visit; `SectionTitle` a section's heading, left out inside a fold, which already says it.
 * LOOK_CSS is drawn once by the desk. Colors are the desk's tokens; the one teal marks state.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Button, type ButtonProps } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Text";
import { STAGES, type Stage } from "@/lib/leads/leads";
import { glyph } from "@/components/desk/chrome";

export function Pill({ className, ...p }: Omit<ButtonProps, "variant" | "size">) {
  return <Button variant="ghost" size="sm" className={`jgl-pill${className ? ` ${className}` : ""}`} {...p} />;
}
export const ChevronGlyph = glyph(<path d="M14.5 5l-7 7 7 7" />);

/** Their first letter, where a photo would be: the desk holds none. `me`: his own two. */
export function Initial({ name, big, me }: { name: string; big?: boolean; me?: boolean }) {
  return (
    <span aria-hidden className={`jgl-th${big ? " jgl-th-big" : ""}`}>
      {me ? "JG" : (name.replace(/^(ig|tel):@?/, "").trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

const ROAD: readonly Stage[] = STAGES.filter((s) => s !== "Lost");
/** How far along the road a stage is, as a dot that fills with teal. */
export function StageMark({ stage }: { stage: Stage }) {
  const at = ROAD.indexOf(stage);
  return <i aria-hidden className="jgl-mark" style={{ "--k": `${at < 0 ? 0 : Math.round(18 + (at * 82) / 8)}%` } as React.CSSProperties} />;
}

const InFold = React.createContext(false);
export function SectionTitle({ children }: { children: React.ReactNode }) {
  return React.use(InFold) ? null : <Heading level={2}>{children}</Heading>;
}

/** Which sections he opened or shut, by section and not by lead: kept until the desk is loaded again. */
const kept = new Map<string, boolean>();
export function Fold({
  id,
  title,
  note,
  open: first = false,
  hold = false,
  children,
}: {
  id: string;
  title: string;
  /** What is inside, in a word or two, while it is shut. */
  note?: React.ReactNode;
  /** Open until he shuts it. */
  open?: boolean;
  /** A form in it is open, so it stays open. */
  hold?: boolean;
  children: React.ReactNode;
}) {
  const [own, setOwn] = React.useState(() => kept.get(id) ?? first);
  const open = own || hold;
  const box = React.useId();
  return (
    <section className="jgl-fold">
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={box}
          onClick={() => {
            kept.set(id, !open);
            setOwn(!open);
          }}
        >
          <i aria-hidden />
          {title}
          {note && !open ? <span>{note}</span> : null}
        </button>
      </h2>
      {/* Shut, it stays in the page: a note half typed is still there. */}
      <div id={box} hidden={!open} className="jgl-in-fold">
        <InFold value={true}>{children}</InFold>
      </div>
    </section>
  );
}

const ink = (pct: number) => `color-mix(in oklab,var(--color-text-primary) ${pct}%,transparent)`;
const teal = (pct: number) => `color-mix(in oklab,var(--color-accent) ${pct}%,transparent)`;
const MONO = "var(--font-family-code)";
export const LOOK_CSS = `
[data-look]{--ring:inset 0 0 0 .5px light-dark(oklch(0 0 0/26%),oklch(1 0 0/20%));--line:light-dark(oklch(0 0 0/11%),oklch(1 0 0/11%));background:var(--color-background-body)}
[data-look] .jgl-pill{min-height:32px;padding-inline:13px;border-radius:99px;box-shadow:var(--ring);font-weight:500;font-size:14px;white-space:nowrap}
[data-look] .jgl-pill[aria-pressed=true]{background-color:${teal(16)};color:light-dark(color-mix(in oklab,var(--color-text-accent) 80%,#000),var(--color-text-accent))}
[data-look] .jgl-go{background-color:var(--color-accent);color:light-dark(#fff,oklch(.16 .02 195));box-shadow:none}
[data-look] .jgl-ag{font:500 12px/1.3 ${MONO};color:var(--color-text-secondary);white-space:nowrap}
[data-look] .jgl-grow{flex:1}
[data-look] .jgl-th{width:30px;height:30px;border-radius:7px;background:light-dark(oklch(.9 .003 250),rgb(255 255 255/.09));display:grid;place-items:center;flex:none;color:var(--color-text-secondary);font:600 12px/1 var(--font-family-body)}
[data-look] .jgl-th-big{width:76px;height:96px;border-radius:9px;font-size:26px}
[data-look] .jgl-mark{width:8px;height:8px;border-radius:9px;flex:none;background:color-mix(in oklab,var(--color-accent) var(--k),light-dark(oklch(.9 .003 250),rgb(255 255 255/.09)))}
[data-look] .jgl-scroll{flex:1;min-height:0;overflow:hidden auto;scrollbar-width:thin;scrollbar-color:var(--line) transparent}
[data-look] :is(.jgl-fold h2 button,.jgl-it,.jgl-cd,.jgl-cb):focus-visible{outline:2px solid var(--color-accent);outline-offset:2px}

[data-look] .jgl-rail{width:56px;height:100%;overflow:hidden auto;scrollbar-width:none;padding:18px 0;display:flex;flex-direction:column;align-items:center;gap:6px;color:var(--color-text-secondary);border-inline-end:.5px solid var(--line)}
[data-look] .jgl-rail>span{position:relative;flex:none}
[data-look] .jgl-rail :is(button,a){width:36px;height:36px;border-radius:10px;color:inherit}
[data-look] .jgl-rail svg{width:19px;height:19px}
[data-look] .jgl-rail [aria-current]{color:var(--color-text-primary);background-color:${ink(8)}}
[data-look] .jgl-rail b{position:absolute;top:-3px;right:-7px;min-width:15px;padding:0 3px;border-radius:9px;background:var(--color-background-body);font:500 10.5px/15px ${MONO};color:var(--color-text-primary);text-align:center;pointer-events:none}

[data-look] .jgl-move{display:flex;height:100%;min-width:0}
[data-look] .jgl-ls{padding:16px 10px 30px}
[data-look] .jgl-move[data-beside] .jgl-ls{flex:none;width:352px;border-inline-end:.5px solid var(--line)}
[data-look] .jgl-ls>header{display:flex;align-items:center;gap:9px;padding:0 8px;min-height:32px}
[data-look] :is(.jgl-ls,.jgl-bd) h1{font:700 19px/1.1 var(--font-family-heading);letter-spacing:-.02em;margin:0;white-space:nowrap;outline:0}
[data-look] .jgl-ls section{margin-top:18px}
[data-look] .jgl-ls h2{font:500 13px/1.45 var(--font-family-body);letter-spacing:0;color:var(--color-text-secondary);padding:0 8px 5px;margin:0}
[data-look] .jgl-ls h2[data-late]{color:var(--color-text-error)}
[data-look] .jgl-ls li{border-radius:10px}
[data-look] .jgl-row{display:grid;grid-template-columns:30px 1fr auto 7px;gap:11px;align-items:center;min-width:0}
[data-look] .jgl-tx{min-width:0}
[data-look] .jgl-tx>*{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-look] .jgl-tx b{font:500 15px/1.3 var(--font-family-body);color:var(--color-text-primary)}
[data-look] .jgl-tx span{font:400 13.5px/1.35 var(--font-family-body);color:var(--color-text-secondary)}
[data-look] .jgl-dot{width:7px;height:7px;border-radius:9px;background:var(--color-accent)}
[data-look] .jgl-none{padding:18px 8px;margin:0;color:var(--color-text-secondary)}
[data-look] .jgl-hints{padding:18px 8px 0}
[data-look] .jgl-side{flex:1;min-width:0;height:100%}
[data-look] .jgl-keep:not([hidden]){height:100%}

[data-look] .jgl-rec{display:flex;flex-direction:column;height:100%;min-width:0;background:var(--color-background-body)}
[data-look] .jgl-rec .jgl-scroll::after{display:none}
[data-look] .jgl-rin{max-width:760px;margin:0 auto;padding:16px 32px 30px}
[data-look] .jgl-acts{display:flex;align-items:center;gap:8px}
[data-look] .jgl-crumb{display:flex;align-items:center;gap:8px;min-height:32px;color:var(--color-text-secondary);font:400 14px/1.45 var(--font-family-body)}
[data-look] .jgl-rin>header{display:flex;align-items:center;gap:18px;margin:44px 0 20px}
[data-look] .jgl-rin>header>div{min-width:0;display:grid;gap:9px}
[data-look] .jgl-rin>header>div>div{row-gap:2px!important}
[data-look] .jgl-rin h1{font:800 34px/1.05 var(--font-family-heading);letter-spacing:-.04em;margin:0;overflow-wrap:anywhere}
[data-look] .jgl-notes{display:grid;gap:12px;margin-top:16px}
[data-look] .jgl-notes:empty{display:none}
[data-look] .jgl-fold{margin-top:22px}
[data-look] .jgl-fold h2{margin:0;font:500 13.5px/1.45 var(--font-family-body);letter-spacing:0;color:var(--color-text-secondary)}
[data-look] .jgl-fold h2 button{display:inline-flex;align-items:center;gap:9px;min-height:32px;max-width:100%;padding:0 6px 0 0;border:0;border-radius:6px;background:none;font:inherit;letter-spacing:0;color:inherit;cursor:pointer;text-align:start}
[data-look] .jgl-fold h2 span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:500 12px/1.3 ${MONO}}
[data-look] .jgl-fold h2 i{width:6px;height:6px;flex:none;margin:0 2px 0 1px;border:solid currentColor;border-width:0 1.4px 1.4px 0;transform:rotate(-45deg);transition:transform 120ms}
[data-look] .jgl-fold h2 [aria-expanded=true] i{transform:rotate(45deg)}
[data-look] .jgl-in-fold{padding-top:4px}
[data-look] .jgl-fold:has(>h2 [aria-expanded=false])+.jgl-fold:has(>h2 [aria-expanded=false]){margin-top:6px}
[data-look] .jgl-pan{border-radius:12px;box-shadow:var(--ring);background:${ink(2.5)}}
[data-look] .jgl-cells{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));padding:14px 16px;gap:12px}
[data-look] .jgl-cells>div{min-width:0}
[data-look] :is(.jgl-cells,.jgl-ln)>span,[data-look] .jgl-cells>div>span{display:block;color:var(--color-text-secondary);font:400 13px/1.45 var(--font-family-body)}
[data-look] :is(.jgl-cells,.jgl-ln) b{display:flex;align-items:center;gap:8px;min-width:0;font:500 15px/1.45 var(--font-family-body)}
[data-look] .jgl-pick{margin:-4px -12px -5px}
[data-look] .jgl-ln{display:flex;align-items:center;gap:10px;min-height:50px;padding:9px 12px 9px 16px;border-top:.5px solid var(--line)}
[data-look] .jgl-ln>span{width:72px;flex:none}
[data-look] .jgl-ln b{flex:1}
[data-look] .jgl-sheet{padding:6px 16px 16px}
[data-look] .jgl-msg{display:flex;gap:13px;padding:10px 0}
[data-look] .jgl-msg>div{min-width:0;flex:1}
[data-look] .jgl-msg p{margin:0;font:400 15px/1.5 var(--font-family-body)}
[data-look] .jgl-msg p:first-child{display:flex;flex-wrap:wrap;gap:0 10px;align-items:baseline}
[data-look] .jgl-msg b{font-weight:600}
[data-look] .jgl-cmp{flex:none;padding:0 32px 18px}
[data-look] .jgl-cb{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;max-width:696px;margin:0 auto;min-height:48px;padding:0 18px;border:0;border-radius:99px;box-shadow:var(--ring);background:${ink(3)};color:var(--color-text-secondary);font:400 15px/1.45 var(--font-family-body);letter-spacing:0;cursor:pointer;text-align:start}
@media (hover:hover){[data-look] .jgl-cb:hover{background:${ink(6)}}}

[data-look] .jgl-board{display:flex;flex-direction:column;height:100%;min-width:0}
[data-look] .jgl-bd{flex:none;min-width:0;padding:16px 0 0 24px}
[data-look] .jgl-bd>header{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding-inline-end:24px}
[data-look] .jgl-bd h1{margin-inline-end:10px}
[data-look] .jgl-filters{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;padding:12px 24px 0 0}
[data-look] .jgl-cols{flex:1;min-height:0;display:flex;gap:8px;align-items:flex-start;padding:16px 24px 24px;overflow:auto;scrollbar-width:thin;scrollbar-color:var(--line) transparent}
[data-look] .jgl-cols>section{flex:0 0 212px;min-height:120px;padding:4px;border-radius:14px;box-shadow:var(--ring);transition:background-color 120ms}
[data-look] .jgl-cols>section[data-over]{background-color:${teal(8)}}
[data-look] .jgl-cols h2{display:flex;align-items:center;gap:8px;margin:0;padding:9px 9px 11px;font:600 14.5px/1.2 var(--font-family-body);letter-spacing:-.01em}
[data-look] .jgl-card{position:relative;margin-bottom:4px}
[data-look] .jgl-cd{display:block;width:100%;min-height:48px;padding:12px 13px;border:0;border-radius:10px;background-color:${ink(5)};color:inherit;font:400 14px/1.45 var(--font-family-body);letter-spacing:0;text-align:start;cursor:grab;transition:background-color 120ms}
@media (hover:hover){[data-look] .jgl-cd:hover{background-color:${ink(8)}}}
[data-look] .jgl-cd:active{background-color:${ink(11)}}
[data-look] .jgl-cd b{display:block;font:500 15px/1.25 var(--font-family-body);overflow-wrap:anywhere}
[data-look] .jgl-cd>span{display:flex;justify-content:space-between;gap:8px;margin-top:5px;color:var(--color-text-secondary);font-variant-numeric:tabular-nums}
[data-look] .jgl-card>div{position:absolute;top:8px;right:6px}
[data-look] .jgl-card b{padding-inline-end:26px}
@media (hover:hover) and (pointer:fine){[data-look] .jgl-card:not(:hover,:focus-within)>div:not(:has([aria-expanded=true])){opacity:0}}
[data-look] .jgl-rules{display:grid;gap:8px;font:400 15px/1.45 var(--font-family-body)}
[data-look] .jgl-rules b{font-weight:600}

@media (pointer:coarse){[data-look] .jgl-pill,[data-look] .jgl-fold h2 button{min-height:44px}[data-look] .jgl-rail :is(button,a){width:44px;height:44px}}
@media (max-width:760px){
[data-look] .jgl-pill{min-height:44px;padding-inline:15px}
[data-look] .jgl-ls{flex:1;min-width:0;padding:16px 8px 30px}
[data-look] :is(.jgl-ls,.jgl-bd) h1{font-size:30px;font-weight:800;letter-spacing:-.04em}
[data-look] .jgl-ls>header{flex-wrap:wrap;gap:6px}
[data-look] .jgl-ls>header .jgl-pill{flex:none}
[data-look] .jgl-ls>header .jgl-pill[aria-label=Search]{width:44px;padding:0}
[data-look] .jgl-row{grid-template-columns:40px 1fr auto 7px;min-height:44px}
[data-look] .jgl-row .jgl-th{width:40px;height:40px}
[data-look] .jgl-rin{padding:12px 16px 24px}
[data-look] .jgl-crumb{flex-wrap:wrap;justify-content:flex-end}
[data-look] .jgl-rin>header{margin:26px 0 18px}
[data-look] .jgl-rin h1{font-size:29px}
[data-look] .jgl-cells{grid-template-columns:repeat(2,minmax(0,1fr))}
[data-look] .jgl-ln{flex-wrap:wrap}
[data-look] .jgl-ln b{flex:1 1 60%}
[data-look] .jgl-cmp{padding:0 16px calc(16px + env(safe-area-inset-bottom))}
[data-look] .jgl-fold h2 button{min-height:44px}
[data-look] .jgl-bd{padding:16px 0 0 16px}
[data-look] .jgl-bd>header,[data-look] .jgl-filters{padding-inline-end:16px}
[data-look] .jgl-cols{padding:16px 16px calc(88px + env(safe-area-inset-bottom));scroll-snap-type:x proximity;scroll-padding-inline:16px}
[data-look] .jgl-cols>section{flex-basis:262px;scroll-snap-align:start}
}
@media (min-width:761px) and (max-width:1099px){[data-look] .jgl-move[data-beside] .jgl-ls{width:300px}[data-look] .jgl-rin{padding-inline:20px}[data-look] .jgl-cmp{padding-inline:20px}[data-look] .jgl-cells{grid-template-columns:repeat(2,minmax(0,1fr))}}
/* Beside the list under 960 only while a form holds text: the lead has the width, not the list. */
@media (max-width:959px){[data-look] .jgl-move[data-beside] .jgl-ls{display:none}}
@media (prefers-reduced-motion:reduce){[data-look] :is(.jgl-fold i,.jgl-cd,.jgl-cols>section){transition:none}}
`;
