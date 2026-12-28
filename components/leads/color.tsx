"use client";

/* ── the desk in color (lib/flags/deskcolor.ts) ───────────────────
 * From the mock Julian approved 2026-12-25: the page's ground is one gradient per tab, a card's is its stage's, late is red, and
 * nothing has an outline. COLOR_CSS is drawn once by the desk; the skin works by setting Astryx's own tokens on the desk's root.
 * Pages and work (`data-plain`) keeps the plain tokens: the site editor is not restyled.
 * Motion: cards lean to a mouse, glide when the list changes, and come in once when a page is opened (never on a refresh).
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { flushSync } from "react-dom";
import { MoreMenu } from "@astryxdesign/core/MoreMenu";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { STAGES, isLate, listStage, shootTag, type LeadSummary, type Stage } from "@/lib/leads/leads";
import { dayLabel, dollarsLabel, isCall, nextStep, now, shootDay, stageWord } from "@/lib/leads/lead-desk";
import { STAGE_GROUPS, leadColor, stageColor, stageGroup, type StageGroup } from "@/lib/leads/stage-color";
import { useBoard, type BoardProps } from "@/components/leads/board";
import { sectionOf, type View } from "@/components/leads/desk-nav";
import { EmptyLine } from "@/components/leads/states";

const TABS: Partial<Record<View, string>> = {
  today: "oklch(.55 .09 195)",
  todo: "oklch(.55 .09 195)",
  leads: "oklch(.55 .12 290)",
  mail: "oklch(.55 .11 250)",
  calendar: "oklch(.55 .1 52)",
  proofs: "oklch(.55 .12 2)",
  money: "oklch(.55 .09 160)",
  rates: "oklch(.55 .09 160)",
  stats: "oklch(.55 .09 122)",
  pages: "oklch(.55 .12 325)",
};
/** The color a page's ground is made from; Settings, More and New lead stay near grey. */
export const tabColor = (v: View) => TABS[v] ?? TABS[sectionOf(v)?.[0] ?? v] ?? "oklch(.55 .02 270)";

const still = () => typeof matchMedia !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches;
const EASE = "cubic-bezier(.22,1,.36,1)";
const CARD = "[data-card]";

/** A small round head for someone he holds no photo of. */
export function Face() {
  return (
    <svg aria-hidden viewBox="0 0 32 32" className="jgc-av">
      <circle cx="16" cy="13" r="5.4" />
      <path d="M5.5 29c1-6.6 5.2-9.6 10.5-9.6S25.5 22.4 26.5 29z" />
    </svg>
  );
}

/** What a lead's card says. `level`: the name is the page's heading. `tag`: the card is about their paper, not their stage. */
export function CardFace({ l, late, reason, level, tag }: { l: LeadSummary; late?: boolean; reason?: string; level?: 1; tag?: string }) {
  const day = shootDay(l) ?? (isCall(l) ? l.when : undefined);
  const [month, date] = day ? dayLabel(day).split(" ") : [];
  const Name = level ? "h1" : "b";
  const name = l.name || l.email;
  const red = late || (!tag && isLate(l, now()));
  const next = reason ?? nextStep(l) ?? (l.quote ? dollarsLabel(l.quote) : null);
  return (
    <>
      <span className="jgc-tag">
        {tag ?? stageWord(l)}
        {red ? ", late" : null}
      </span>
      {day ? (
        <span className="jgc-big">
          <small>{month}</small>
          {date}
        </span>
      ) : (
        <span className="jgc-big jgc-nd">No date yet</span>
      )}
      <span className="jgc-cap">
        <Name title={name}>{name}</Name>
        <span>{(isCall(l) && day ? "Call" : shootTag(l.kind)) || "Lead"}</span>
        {next ? (
          <span className="jgc-next" data-late={red ? "" : undefined} title={next}>
            {next}
          </span>
        ) : null}
        <Face />
      </span>
    </>
  );
}

/** One lead as a square in its stage's color. The menu is beside the face, not in it: the face is what tilts. */
export function LeadCard({
  l,
  open,
  late,
  reason,
  onMove,
  at,
  drag,
}: {
  l: LeadSummary;
  open: (l: LeadSummary) => void;
  late?: boolean;
  reason?: string;
  onMove?: (l: LeadSummary, stage: Stage) => void;
  /** Its place in the list, for the order the cards come in. */
  at: number;
  drag?: Omit<React.HTMLAttributes<HTMLDivElement>, "style">;
}) {
  const name = l.name || l.email;
  return (
    <div
      className="jgc"
      data-card={l.id}
      data-lead-id={l.id}
      data-lead-stage={listStage(l)}
      data-lead-stages={STAGES.join("|")}
      style={{ "--s": leadColor(l, now(), late), "--i": Math.min(at, 14) } as React.CSSProperties}
      {...drag}
    >
      <button type="button" className="jgc-face" data-tilt="" onClick={(e) => grow(e.currentTarget, () => open(l))}>
        <CardFace l={l} late={late} reason={reason} />
      </button>
      {onMove ? (
        <div className="jgc-more">
          <MoreMenu
            label={`Move ${name}`}
            size="sm"
            alignment="end"
            items={[
              {
                type: "section",
                title: "Move to",
                items: STAGES.filter((s) => s !== "Lost" && s !== l.stage).map((s) => ({ label: s, onClick: () => onMove(l, s) })),
              },
            ]}
          />
        </div>
      ) : null}
    </div>
  );
}

/** Every open lead as a card, by the five colors. */
export function CoversDesk({ leads, open, onMove, lateIds, none, phone }: BoardProps & { lateIds: ReadonlySet<string>; none: string; phone: boolean }) {
  const [pick, setPick] = React.useState<StageGroup | "All">("All");
  const box = React.useRef<HTMLDivElement>(null);
  const shown = leads.filter((l) => pick === "All" || stageGroup(listStage(l)) === pick);
  useGlide(box, shown.map((l) => l.id).join());
  return (
    <div>
      <div className="jgc-stages">
        <SegmentedControl label="Stage" value={pick} onChange={(v) => setPick(v as StageGroup | "All")} size={phone ? "lg" : "sm"}>
          <SegmentedControlItem value="All" label="All" />
          {STAGE_GROUPS.map(([g]) => (
            <SegmentedControlItem key={g} value={g} label={g} />
          ))}
        </SegmentedControl>
      </div>
      <div className="jgc-wall" ref={box}>
        {shown.map((l, i) => (
          <LeadCard key={l.id} l={l} at={i} open={open} onMove={onMove} late={lateIds.has(l.id!)} />
        ))}
      </div>
      {shown.length ? null : <EmptyLine rows={3}>{leads.length ? `Nobody is at ${pick}.` : none}</EmptyLine>}
    </div>
  );
}

/** The board with the same cards: a column per stage, dropped or moved from the menu. */
export function ColorBoard(props: BoardProps & { lateIds: ReadonlySet<string> }) {
  const { over, rowsOf, column, card } = useBoard(props);
  const box = React.useRef<HTMLDivElement>(null);
  useGlide(box, props.leads.map((l) => l.id + l.stage).join());
  return (
    <div className="jgc-cols" role="group" aria-label="Board" ref={box}>
      {STAGES.filter((s) => s !== "Lost").map((s) => {
        const rows = rowsOf(s);
        const sum = rows.reduce((n, l) => n + (l.quote ?? 0), 0);
        return (
          <section key={s} aria-label={s} data-over={over === s ? "" : undefined} style={{ "--s": stageColor(s) } as React.CSSProperties} {...column(s)}>
            <h2>
              {s}
              <span>{sum ? dollarsLabel(sum) : rows.length || ""}</span>
            </h2>
            {rows.map((l, i) => (
              <LeadCard key={l.id} l={l} at={i} open={props.open} onMove={props.onMove} late={props.lateIds.has(l.id!)} drag={card(l)} />
            ))}
          </section>
        );
      })}
    </div>
  );
}

/* ── motion ─────────────────────────────────────────────────────── */

const SHARED = "jg-lead-card";
const tag = (el: Element | null | undefined, name: string) => (el as HTMLElement | null)?.style.setProperty("view-transition-name", name);
const canGrow = () => typeof document.startViewTransition === "function" && !still() && innerWidth > 760;

/** The card he pressed grows into the lead's own card. A phone keeps its push (swipe-back.tsx). */
function grow(from: HTMLElement, go: () => void) {
  if (!canGrow()) return go();
  tag(from, SHARED);
  const t = document.startViewTransition(() => {
    flushSync(go);
    from.style.removeProperty("view-transition-name");
    tag(document.querySelector("[data-lead-card-top]"), SHARED);
  });
  void t.finished.finally(() => {
    from.style.removeProperty("view-transition-name");
    (document.querySelector("[data-lead-card-top]") as HTMLElement | null)?.style.removeProperty("view-transition-name");
  });
}
/** And back into its place in the list. */
export function shrink(id: string, go: () => void) {
  const from = document.querySelector("[data-lead-card-top]");
  if (!canGrow() || !from) return go();
  tag(from, SHARED);
  let to: HTMLElement | null = null;
  const t = document.startViewTransition(() => {
    flushSync(go);
    // He may have been asked about unsaved words, and stayed.
    if (from.isConnected) return;
    to = document.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"] [data-tilt]`);
    tag(to, SHARED);
  });
  void t.finished.finally(() => {
    to?.style.removeProperty("view-transition-name");
    (from as HTMLElement).style.removeProperty("view-transition-name");
  });
}

/** Cards that stay move to their new place, and new ones fade in, when `key` changes. */
function useGlide(box: React.RefObject<HTMLElement | null>, key: string) {
  // Places inside the page, which a scroll does not change; a new width moves every card, and that is no glide.
  const was = React.useRef<{ w: number; at: Map<string, [number, number]> } | null>(null);
  React.useLayoutEffect(() => {
    const cards = [...(box.current?.querySelectorAll<HTMLElement>(CARD) ?? [])];
    const old = was.current;
    was.current = { w: innerWidth, at: new Map(cards.map((c) => [c.dataset.card!, [c.offsetLeft, c.offsetTop]])) };
    if (!old || old.w !== innerWidth || still() || typeof Element.prototype.animate !== "function") return;
    for (const c of cards) {
      const o = old.at.get(c.dataset.card!);
      const [x, y] = o ? [o[0] - c.offsetLeft, o[1] - c.offsetTop] : [0, 0];
      if (!o) c.animate([{ opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1 }], { duration: 260, easing: EASE });
      else if (Math.abs(x) + Math.abs(y) > 2) c.animate([{ translate: `${x}px ${y}px` }, { translate: "0 0" }], { duration: 380, easing: EASE });
    }
  }, [box, key]);
}

/** The mouse over a card leans it, and `enter` (the page, once its leads are in) brings its cards in. On the desk's root. */
export function useColorMotion(on: boolean, enter: string) {
  const [root, setRoot] = React.useState<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (!on || !root) return;
    let card: HTMLElement | null = null;
    let frame = 0;
    const flat = () => {
      cancelAnimationFrame(frame);
      card?.removeAttribute("data-lean");
      for (const p of ["--rx", "--ry", "--px", "--py"]) card?.style.removeProperty(p);
      card = null;
    };
    const move = (e: PointerEvent) => {
      const c = e.pointerType === "mouse" && !e.buttons && !still() ? ((e.target as Element).closest?.(".jgc")?.querySelector<HTMLElement>("[data-tilt]") ?? null) : null;
      if (c !== card) flat();
      if (!c) return;
      card = c;
      const { clientX, clientY } = e;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = c.getBoundingClientRect();
        const x = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
        const y = Math.min(1, Math.max(0, (clientY - r.top) / r.height));
        c.setAttribute("data-lean", "");
        const set = (k: string, v: string) => c.style.setProperty(k, v);
        set("--ry", `${((x - 0.5) * 14).toFixed(2)}deg`);
        set("--rx", `${((0.5 - y) * 14).toFixed(2)}deg`);
        set("--gx", `${(x * 100).toFixed(1)}%`);
        set("--gy", `${(y * 100).toFixed(1)}%`);
        set("--px", `${((x - 0.5) * 7).toFixed(1)}px`);
        set("--py", `${((y - 0.5) * 7).toFixed(1)}px`);
      });
    };
    root.addEventListener("pointermove", move);
    root.addEventListener("pointerleave", flat);
    root.addEventListener("dragstart", flat);
    return () => {
      flat();
      root.removeEventListener("pointermove", move);
      root.removeEventListener("pointerleave", flat);
      root.removeEventListener("dragstart", flat);
    };
  }, [on, root]);
  React.useLayoutEffect(() => {
    if (!on || !root || !enter) return;
    root.setAttribute("data-enter", "");
    const t = setTimeout(() => root.removeAttribute("data-enter"), 900);
    return () => {
      clearTimeout(t);
      root.removeAttribute("data-enter");
    };
  }, [on, root, enter]);
  return setRoot;
}

/* ── the skin ───────────────────────────────────────────────────── */

const D = "[data-astryx-desk][data-color]";
const PLAIN =
  "--color-background-body:light-dark(oklch(.945 .003 250),oklch(.145 .003 70));--color-background-card:light-dark(#fff,oklch(.185 .003 70));--color-background-surface:light-dark(#fff,oklch(.185 .003 70));--color-background-muted:light-dark(oklch(.92 .003 250),oklch(.21 .003 70));";
const NOISE =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='400'%3E%3Cfilter id='n'%3E%3CfeTurbulence baseFrequency='.8' stitchTiles='stitch' numOctaves='2'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 .05 0'/%3E%3C/filter%3E%3Crect width='400' height='400' filter='url(%23n)'/%3E%3C/svg%3E\")";
// The color fades to clear, never to the ground: the LEADS app's Glass takes the ground away, and a fade to it ended in a hard edge.
// 30px is the app's title strip above the desk; in a browser it is off the screen.
export const COLOR_CSS = `
@property --c{syntax:"<color>";inherits:true;initial-value:oklch(.55 .09 195)}
${D}{--a1:.37;--a2:.245;--gc:1;--s1:.36;--sc:.85;--ground:#0b0b0c;--face:#19191b;--soft:#b9b6b0;--red:#ff8b7c;--veil:rgb(255 255 255/.07);--glare:rgb(255 255 255/.13);--dot:.76;--nav:.38;
--accent-c:oklch(from var(--c) .76 min(c,.11) h);--color-accent:var(--accent-c);--color-text-accent:var(--accent-c);
--color-background-body:transparent;--color-background-card:rgb(24 24 26/.78);--color-background-surface:rgb(24 24 26/.78);--color-background-muted:rgb(255 255 255/.07);--leads-bar:rgb(22 22 24/.94);--color-text-secondary:var(--soft);--color-text-disabled:light-dark(#66635d,#8f8c86);--font-family-code:var(--font-family-body);
isolation:isolate;transition:--c .6s ${EASE};background:var(--ground)}
${D}[data-color=light]{--a1:.87;--a2:.92;--gc:.55;--s1:.88;--sc:.6;--ground:#f3f3f1;--face:#fff;--soft:#54514b;--red:#93180f;--veil:rgb(0 0 0/.05);--glare:rgb(255 255 255/.7);--dot:.55;--nav:.88;
--accent-c:oklch(from var(--c) .45 min(c,.11) h);--color-background-card:rgb(255 255 255/.8);--color-background-surface:rgb(255 255 255/.8);--color-background-muted:rgb(0 0 0/.05);--leads-bar:rgb(255 255 255/.94)}
${D} [data-layer]{isolation:isolate}
${D}::before,${D} [data-layer]::before{content:"";position:absolute;inset:0 0 auto;height:min(820px,100%);z-index:-1;pointer-events:none;mask-image:linear-gradient(#000 30%,transparent 97%);background:${NOISE},linear-gradient(255deg,oklch(from var(--c) var(--a1) calc(c*var(--gc)) h),oklch(from var(--c) var(--a2) calc(c*.7*var(--gc)) calc(h + 18)) 42%,transparent 88%)}
@media (hover:hover) and (pointer:fine){${D}::before{top:-30px}}
${D} :is([data-plain],dialog,[role=dialog],[role=menu],[role=listbox],[popover]){${PLAIN}}
${D} [data-plain]{--color-accent:light-dark(oklch(.5 .09 195),oklch(.72 .095 195));--color-text-accent:light-dark(oklch(.5 .09 195),oklch(.72 .095 195));--color-text-secondary:light-dark(#54514b,#b9b6b0);height:100%;background:var(--color-background-body)}
${D} :is(.astryx-card,.astryx-clickable-card):not([data-plain] *){border-color:transparent;box-shadow:none;border-radius:18px}
${D} :is(h1,h2,h3,.astryx-text[data-type=display-1]):not([data-plain] *){font-weight:500!important;letter-spacing:-.02em!important}
${D} .astryx-side-nav{height:calc(100% - 28px);margin:14px 0 14px 14px;width:auto!important;border-radius:18px;background:var(--color-background-card)}
${D} .astryx-side-nav-item[data-selected=selected],${D} nav [aria-current=page]>span:first-child{background-color:oklch(from var(--c) var(--nav) calc(c*.6) h)!important;transition:background-color .3s}
${D} .astryx-button[data-variant=primary]:not([data-plain] *){background-color:var(--color-text-primary);color:light-dark(#fff,#111)}
${D} .astryx-section:not([data-plain] *){margin-inline:0!important;width:auto!important;max-width:100%;border-radius:18px}
${D} .astryx-layout-content div:has(>.astryx-section):not([data-plain] *){margin-inline:0!important}
${D} .jgc-tabs{margin:0 12px calc(12px + env(safe-area-inset-bottom));padding:0 0 4px!important;border:0!important;border-radius:24px;overflow:hidden}

.jgc{position:relative;aspect-ratio:1;min-width:0;container:jgc/inline-size}
.jgc-face{position:absolute;inset:0;display:block;width:100%;padding:0;border:0;border-radius:16px;overflow:hidden;color:var(--color-text-primary);font:400 14px/1.4 var(--font-family-body);letter-spacing:0;text-align:start;cursor:pointer;font-variant-numeric:tabular-nums;background:linear-gradient(215deg,oklch(from var(--s) var(--s1) calc(c*var(--sc)) h),var(--face) 82%)}
.jgc-face:focus-visible{outline:2px solid var(--color-accent);outline-offset:3px}
.jgc[draggable=true] .jgc-face{cursor:grab}
.jgc-tag{position:absolute;top:10px;left:10px;max-width:calc(100% - 54px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:5px 10px;border-radius:9px;background:var(--veil);font-size:12px;line-height:1.3}
.jgc-tag::before{content:"";display:inline-block;width:6px;height:6px;margin-right:7px;border-radius:9px;vertical-align:2px;background:oklch(from var(--s) var(--dot) c h)}
.jgc-big{position:absolute;left:14px;top:42px;font-size:28px;line-height:1.1;letter-spacing:-.03em;white-space:nowrap;font-variant-numeric:proportional-nums}
.jgc-big small{margin-right:5px;font-size:16px;letter-spacing:0;color:var(--soft)}
.jgc-nd{font-size:16px;letter-spacing:-.01em;line-height:1.5;color:var(--soft)}
.jgc-cap{position:absolute;left:14px;right:12px;bottom:13px;color:var(--soft);font-size:13px}
.jgc-cap>:not(svg){display:block;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.jgc-cap :is(b,h1){font:500 16px/1.4 var(--font-family-body);letter-spacing:0;color:var(--color-text-primary)}
.jgc-next{display:none!important}.jgc-next[data-late]{color:var(--red)}
.jgc-av{display:none;border-radius:50%;background:light-dark(#dcdad5,#2c2c2f);fill:light-dark(#8d8a84,#85827c)}
.jgc-cap .jgc-av{position:absolute;right:0;bottom:2px;width:32px;height:32px}
@container jgc (min-width:150px){.jgc-cap{padding-right:40px}.jgc-cap .jgc-av{display:block}.jgc-big{font-size:34px}.jgc-nd{font-size:16px}}
@container jgc (min-width:185px){.jgc-next{display:block!important}.jgc-nd{font-size:22px;line-height:1.3}}
@container jgc (min-width:215px){.jgc-big:not(.jgc-nd){font-size:46px}.jgc-big small{display:block;margin:0 0 2px;line-height:1.4}}
.jgc-more{position:absolute;top:6px;right:6px;z-index:2}
@media (hover:hover) and (pointer:fine){.jgc:not(:hover,:focus-within) .jgc-more:not(:has([aria-expanded=true])){opacity:0}}

.jgc-stages{margin-bottom:14px;max-width:100%;overflow-x:auto;scrollbar-width:none}
.jgc-wall{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px}
.jgc-cols{display:flex;gap:12px;align-items:flex-start;overflow-x:auto;scrollbar-width:thin;scrollbar-color:var(--veil) transparent;padding-bottom:8px}
.jgc-cols>section{flex:0 0 206px;display:grid;gap:10px;align-content:start;min-height:320px;padding:10px;border-radius:18px;background:var(--color-background-card);transition:background-color .12s}
.jgc-cols>section[data-over]{background:color-mix(in oklab,var(--color-accent) 20%,var(--face))}
.jgc-cols h2{display:flex;align-items:center;gap:8px;margin:0;padding:4px 6px 2px;font:500 16px/1.4 var(--font-family-body);letter-spacing:0}
.jgc-cols h2::before{content:"";width:7px;height:7px;border-radius:9px;background:oklch(from var(--s) var(--dot) c h)}
.jgc-cols h2 span{margin-left:auto;font-weight:400;font-size:14px;color:var(--soft);font-variant-numeric:tabular-nums}

.jgc-top{display:grid;grid-template-columns:240px minmax(0,1fr);gap:18px;align-items:start}
.jgc-top>div:last-child{display:grid;gap:14px;min-width:0}
.jgc-top .jgc-face{cursor:default}
.jgc-top .jgc-cap h1{font-size:22px;line-height:1.3;letter-spacing:-.015em}

.jgc-day{max-width:1400px;margin-inline:auto}
.jgc-hi{display:flex;align-items:flex-start;gap:12px;margin:6px 0 20px}
.jgc-hi>div:first-child{flex:1;min-width:0}
.jgc-hi p{margin:0 0 4px;font:400 16px/1.5 var(--font-family-body);color:light-dark(#3f3c37,#dedbd5)}
.jgc-hi h1{margin:0;font:500 46px/1.12 var(--font-family-heading);letter-spacing:-.02em;text-wrap:balance}
.jgc-hi>div:last-child{display:flex;align-items:center;gap:6px}
.jgc-pan{border-radius:18px;background:var(--color-background-card)}
.jgc-start{display:flex;align-items:center;gap:14px;min-height:60px;padding:8px 10px 8px 18px;margin-bottom:12px;font:400 14px/1.5 var(--font-family-body)}
.jgc-start p{flex:1;min-width:0;margin:0;display:flex;flex-wrap:wrap;gap:2px 12px}
.jgc-start b{font-weight:500}.jgc-start span{color:var(--soft);min-width:0;overflow-wrap:anywhere}.jgc-start [data-late]{color:var(--red)}
.jgc-comp{display:grid;grid-template-columns:minmax(210px,300px) minmax(0,1fr);overflow:hidden;margin-bottom:14px}
.jgc-who{display:grid;gap:2px;align-content:start;max-height:348px;overflow-y:auto;scrollbar-width:thin;scrollbar-color:var(--veil) transparent;padding:10px;border-right:1px solid var(--veil)}
.jgc-who button{display:flex;align-items:center;gap:10px;min-width:0;min-height:52px;padding:6px 10px;border:0;border-radius:12px;background:none;color:var(--color-text-primary);font:400 14px/1.4 var(--font-family-body);letter-spacing:0;text-align:start;cursor:pointer;transition:background-color .16s}
.jgc-who button:hover{background:var(--veil)}.jgc-who button[aria-pressed=true]{background:light-dark(rgb(0 0 0/.12),rgb(255 255 255/.14))}
.jgc-who button:focus-visible{outline:2px solid var(--color-accent);outline-offset:-2px}
.jgc-who .jgc-av{display:block;flex:none;width:32px;height:32px}
.jgc-who span{min-width:0}.jgc-who :is(b,small){display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.jgc-who b{font-weight:500}.jgc-who small{font-size:13px;color:var(--soft)}.jgc-who [data-late]{color:var(--red)}
.jgc-said{display:flex;flex-direction:column;gap:10px;min-width:0;min-height:260px;padding:18px}
.jgc-said p{margin:0;font:400 14px/1.5 var(--font-family-body);color:var(--soft)}.jgc-said p b{font-weight:500;color:var(--color-text-primary)}
.jgc-said blockquote{margin:0;max-width:68ch;font:400 16px/1.5 var(--font-family-body);color:var(--color-text-primary);overflow-wrap:anywhere}
.jgc-act{display:flex;flex-wrap:wrap;gap:8px;margin-top:auto;padding-top:10px}.jgc-act>:nth-child(3){margin-left:auto}
.jgc-two{display:grid;grid-template-columns:minmax(0,1fr) 296px;gap:20px;align-items:start}
.jgc-two>div{display:grid;grid-template-columns:minmax(0,1fr);gap:26px;min-width:0}
.jgc-hd{display:flex;align-items:center;min-height:36px;margin-bottom:10px}.jgc-hd h2{flex:1;margin:0;font:500 18px/1.3 var(--font-family-heading);letter-spacing:-.01em}
.jgc-jobs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}

@media (max-width:1100px){.jgc-two{grid-template-columns:minmax(0,1fr)}.jgc-hi h1{font-size:34px}}
@media (max-width:760px){
${D}::before,${D} [data-layer]::before{height:520px}
.jgc-hi{flex-wrap:wrap;gap:4px;margin:2px 0 16px}.jgc-hi>div:first-child{order:2;flex-basis:100%}.jgc-hi>div:last-child{margin-left:auto}.jgc-hi h1{font-size:34px}
.jgc-lists{margin-inline:-16px;padding-inline:16px;overflow-x:auto;scrollbar-width:none}
.jgc-wall{grid-template-columns:repeat(2,minmax(0,1fr))}
.jgc-cols{margin-inline:-16px;padding-inline:16px;scroll-snap-type:x proximity;scroll-padding-inline:16px}.jgc-cols>section{flex-basis:250px;scroll-snap-align:start}
.jgc-top{grid-template-columns:minmax(0,1fr)}.jgc-top .jgc{aspect-ratio:1.25}
.jgc-start{padding-left:16px}.jgc-start p{flex-direction:column;flex-wrap:nowrap}
.jgc-comp{grid-template-columns:minmax(0,1fr)}.jgc-who{display:flex;max-height:none;overflow-x:auto;scrollbar-width:none;border-right:0;border-bottom:1px solid var(--veil)}.jgc-who button{flex:none;padding:6px 13px 6px 6px;border-radius:99px;min-height:44px}.jgc-who small{display:none}
.jgc-said{min-height:180px;padding:16px}.jgc-act>:nth-child(3){margin-left:0}
.jgc-jobs{display:flex;margin-inline:-16px;padding-inline:16px;overflow-x:auto;scrollbar-width:none;scroll-snap-type:x mandatory;scroll-padding:16px}.jgc-jobs>.jgc{flex:0 0 200px;scroll-snap-align:start}}
@media (pointer:coarse){.jgc-more button{min-width:44px;min-height:44px}}

@media (hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference){
[data-tilt]{transform:perspective(720px) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg));transition:transform .5s ${EASE}}
[data-tilt]::after{content:"";position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity .35s;background:radial-gradient(75% 75% at var(--gx,50%) var(--gy,0%),var(--glare),transparent 70%)}
[data-tilt] .jgc-big{translate:var(--px,0px) var(--py,0px);transition:translate .5s ${EASE}}
[data-tilt][data-lean]{transition:transform .09s linear}[data-tilt][data-lean]::after{opacity:1}[data-tilt][data-lean] .jgc-big{transition-duration:.09s}}
@media (prefers-reduced-motion:no-preference){
.jgc-face{transition:scale .16s ${EASE}}.jgc-face:active{scale:.985}
[data-enter] :is(.jgc,.jgc-pan){animation:jgc-in .42s ${EASE} calc(var(--i,0)*26ms) backwards}
@keyframes jgc-in{from{opacity:0;translate:0 14px}}
::view-transition-group(${SHARED}){animation-duration:.38s;animation-timing-function:${EASE}}}
@media (prefers-reduced-motion:reduce){${D}{transition:none}}
`;
