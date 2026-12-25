"use client";

import * as React from "react";
import Link from "next/link";
import { Icon } from "@/components/site/icon";
import { LENSES, ROOMS, inLens, roomOf, type LensKey, type Room } from "@/lib/work/lenses";
import { lensCounts, roomByLabel, roomLabel, wallList } from "@/lib/work/wall-list";
import { Tile, type WorkItem } from "@/components/portfolio/work-tiles";
import { FrameTile, FrameView, type FrameItem } from "@/components/portfolio/frame-view";

/* The Wall: the lens front end of /portfolio, behind `useWall()` (lib/flags/wall.ts). work.tsx owns the state (`lens`,
   and the room as its `filter`); this file draws the lens bar, the room band and the sections, and reads the list. */

type L = Exclude<LensKey, "all">;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The rooms with a page of their own: the round arrow beside their name. The rest are only a filter. */
const PAGE: Record<string, string> = { campaigns: "/brand-campaigns", coverart: "/portfolio/coverart", product: "/portfolio/product-stills" };
const arrow = <Icon name="right" />;

/** What work.tsx reads: the list a lens and room show, the counts, the room the filter names. */
export function useWallModel(work: WorkItem[], chip: Record<string, string>, frames: Record<string, FrameItem[]>, lens: LensKey, filter: string, on: boolean) {
  const cats = React.useMemo(() => {
    const slug = Object.fromEntries(Object.entries(chip).map(([s, l]) => [l, s]));
    const by = new Map(work.map((p) => [p.slug, p.disciplines.flatMap((d) => (slug[d] ? [slug[d]] : []))]));
    return (p: WorkItem) => by.get(p.slug) ?? [];
  }, [work, chip]);
  const counts = React.useMemo(() => (on ? lensCounts(work, cats) : null), [on, work, cats]);
  /* A room's count: its frames for a gallery, else the projects it holds under their own lens (a second-lens one is not counted). */
  const inRoom = React.useMemo(() => {
    const n: Record<string, number> = {};
    if (on && lens !== "all")
      for (const p of work) if (inLens(p.slug, cats(p), lens) === 0) n[roomOf(cats(p), lens).k] = (n[roomOf(cats(p), lens).k] ?? 0) + 1;
    return n;
  }, [on, work, cats, lens]);
  const rooms: Room[] = lens === "all" ? [] : ROOMS[lens];
  const room = roomByLabel(lens, filter, chip);
  const list = React.useMemo(() => (on ? wallList(work, cats, lens, room) : work), [on, work, cats, lens, room]);
  const second = React.useMemo(
    () => new Set(on && lens !== "all" ? list.filter((p) => inLens(p.slug, cats(p), lens) === 1).map((p) => p.slug) : []),
    [on, list, cats, lens],
  );
  const label = (r: Room) => roomLabel(r, chip);
  const count = (r: Room) => (r.gallery ? (frames[label(r)]?.length ?? inRoom[r.k]) : inRoom[r.k]) ?? 0;
  return { cats, counts, rooms, room, list, second, label, count };
}

/** Wheel-less fade on a row that scrolls sideways: the mask goes at the end. */
function useFade(dep: unknown) {
  const ref = React.useRef<HTMLDivElement>(null);
  const sync = React.useCallback(() => {
    const el = ref.current;
    if (el) el.classList.toggle("at-end", el.scrollLeft >= el.scrollWidth - el.clientWidth - 2);
  }, []);
  React.useEffect(() => {
    sync();
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(sync);
    return () => ro.disconnect();
  }, [sync, dep]);
  return [ref, sync] as const;
}

/** Row 1, the lenses as tabs; row 2, the rooms of the lens on. Sticks under the site header. The search and the view
    buttons ride in `.wtslot` once their row has scrolled away (work.tsx portals them there). */
export function LensBar({
  pressed,
  lens,
  counts,
  rooms,
  room,
  count,
  onLens,
  onRoom,
  setSlot,
}: {
  /** The tab that is on, painted at the click. */
  pressed: LensKey;
  /** The lens whose rooms are drawn. */
  lens: LensKey;
  counts: Record<LensKey, number>;
  rooms: Room[];
  room: Room | null;
  count: (r: Room) => number;
  onLens: (k: LensKey) => void;
  onRoom: (r: Room) => void;
  setSlot: (el: HTMLDivElement | null) => void;
}) {
  const multi = rooms.length > 1;
  /* Editorial has one room and All none: the row slides shut, with the last rooms still in it. */
  const [kept, setKept] = React.useState({ lens, rooms });
  if (multi && kept.rooms !== rooms) setKept({ lens, rooms });
  const shown = multi ? rooms : kept.rooms;
  const cta = LENSES.find((l) => l.k === (multi ? lens : kept.lens))?.cta;
  const inline = multi && !room && cta;
  const bar = React.useRef<HTMLDivElement>(null);
  const [tabs, syncTabs] = useFade(pressed);
  const [chips, syncChips] = useFade(shown);
  /* The bar sticks right under the header, whatever height it has at this width. */
  React.useEffect(() => {
    const el = bar.current,
      host = el?.parentElement,
      hdr = document.querySelector<HTMLElement>(".site-hdr");
    if (!el || !host || !hdr) return;
    const set = () => {
      // the fraction too: offsetHeight rounds 60.67 up to 61, and the photos showed through the line left between them
      host.style.setProperty("--wh", `${hdr.getBoundingClientRect().height}px`);
    };
    set();
    const ro = new ResizeObserver(set);
    ro.observe(hdr);
    return () => {
      ro.disconnect();
      host.style.removeProperty("--wh");
    };
  }, []);
  const ctaLink = (cls: string) =>
    cta ? (
      <Link className={cls} href={cta.href} prefetch={false}>
        {cta.label}
      </Link>
    ) : null;
  return (
    <div className="wlens" ref={bar}>
      <div className="wr1">
        <div className="wtabs lbl" ref={tabs} role="group" aria-label="Portfolio lens" onScroll={syncTabs}>
          {LENSES.map((l) => (
            <button key={l.k} type="button" aria-pressed={l.k === pressed} onClick={() => onLens(l.k)}>
              {l.name}
              <span>{counts[l.k]}</span>
            </button>
          ))}
        </div>
        {inline ? ctaLink("btn fill wcta") : null}
        <div className="wtslot" ref={setSlot} />
      </div>
      <div className={multi ? "wr2 on" : "wr2"} inert={!multi}>
        <div>
          <div className="wchips lbl" ref={chips} role="group" aria-label="Rooms" onScroll={syncChips}>
            {shown.map((r) => (
              <button key={r.k} type="button" data-k={r.k} aria-pressed={room?.k === r.k} onClick={() => onRoom(r)}>
                {r.name}
                <span>{count(r)}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      {inline ? <div className="wctar">{ctaLink("btn fill")}</div> : null}
    </div>
  );
}

/** A room picked under a lens: its name, how many, the lens's ask and the room's own page. */
export function RoomBand({ lens, room, n, frames }: { lens: LensKey; room: Room; n: number; frames: boolean }) {
  const cta = LENSES.find((l) => l.k === lens)?.cta;
  const page = PAGE[room.k];
  return (
    <div className="wband">
      <div className="bn">
        <h2>{room.name}</h2>
        <span className="cnt lbl">{frames ? `${n} frames` : `${n} ${n === 1 ? "project" : "projects"}`}</span>
      </div>
      <div className="acts">
        {cta ? (
          <Link className="btn fill" href={cta.href} prefetch={false}>
            {cta.label}
          </Link>
        ) : null}
        {page ? (
          <Link className="rgo" href={page} prefetch={false} aria-label={`${room.name} page`}>
            {arrow}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

/* The columns of the wall (wall.css has the same lines): the preview of a gallery fills a row, or two on a phone. */
const COLS: [string, number][] = [
  ["(min-width:1700px)", 5],
  ["(max-width:700px)", 2],
  ["(max-width:1024px)", 3],
];
const colsNow = () => COLS.find(([q]) => matchMedia(q).matches)?.[1] ?? 4;
const colsWatch = (cb: () => void) => {
  const m = COLS.map(([q]) => matchMedia(q));
  m.forEach((x) => x.addEventListener("change", cb));
  return () => m.forEach((x) => x.removeEventListener("change", cb));
};

/* Jump, and the chip of the section on screen. One scroll listener (WallSections), no React state: the chips are plain
   buttons and only their aria-current moves. */
let lock = 0;
const chipsRow = () => document.querySelector<HTMLElement>("#p-work .wchips");
function light(k: string) {
  const row = chipsRow();
  if (!row) return;
  row.querySelectorAll("[data-k]").forEach((b) => (b.getAttribute("data-k") === k ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current")));
  const b = row.querySelector<HTMLElement>(`[data-k="${k}"]`);
  if (!b) return;
  const l = b.offsetLeft,
    r = l + b.offsetWidth;
  if (l < row.scrollLeft + 16 || r > row.scrollLeft + row.clientWidth - 40) row.scrollTo({ left: Math.max(0, l - 16), behavior: reduced() ? "auto" : "smooth" });
}
const barBottom = () => document.querySelector<HTMLElement>("#p-work .wlens")?.getBoundingClientRect().bottom ?? 0;
function spy() {
  if (performance.now() < lock) return;
  const ss = [...document.querySelectorAll<HTMLElement>("#p-work .rsec")];
  if (!ss.length) return;
  const line = barBottom() + 28;
  let cur = ss[0];
  for (const s of ss) if (s.getBoundingClientRect().top <= line) cur = s;
  if (scrollY + innerHeight >= document.documentElement.scrollHeight - 4) cur = ss[ss.length - 1];
  light(cur.dataset.k!);
}
/** Scrolls to a room's section, its top just under the sticky bar. False when the page has no sections (a search, a room picked). */
export function jumpTo(k: string): boolean {
  const s = document.querySelector<HTMLElement>(`#p-work .rsec[data-k="${k}"]`);
  const bar = document.querySelector<HTMLElement>("#p-work .wlens");
  if (!s || !bar) return false;
  lock = performance.now() + 900;
  light(k);
  const y = s.getBoundingClientRect().top + scrollY,
    hdr = document.querySelector<HTMLElement>(".site-hdr")?.offsetHeight ?? 0;
  // Going down on a touch screen the header tucks away, so the bar sits at the top.
  const tucks = !matchMedia("(min-width: 701px) and (hover: hover) and (pointer: fine)").matches;
  let top = y - hdr - bar.offsetHeight + 1;
  if (tucks && top > scrollY) top = y - bar.offsetHeight + 1;
  scrollTo({ top, behavior: reduced() ? "auto" : "smooth" });
  return true;
}

/** Under a lens with 2+ rooms, no room picked, no search, in the grid: one section per room, flat. */
export function WallSections({
  lens,
  list,
  cats,
  second,
  frames,
  label,
  count,
  whole,
  first,
  onRoom,
}: {
  lens: L;
  list: WorkItem[];
  cats: (p: WorkItem) => string[];
  second: Set<string>;
  frames: Record<string, FrameItem[]>;
  label: (r: Room) => string;
  count: (r: Room) => number;
  /** The cold load builds the first `first` tiles; the rest follow once idle (work.tsx). */
  whole: boolean;
  first: number;
  onRoom: (r: Room) => void;
}) {
  const cols = React.useSyncExternalStore(colsWatch, colsNow, () => 4);
  const [v, setV] = React.useState<{ list: FrameItem[]; at: number | null }>({ list: [], at: null });
  const go = React.useCallback((n: number) => setV((s) => ({ ...s, at: n })), []);
  const close = React.useCallback(() => setV((s) => ({ ...s, at: null })), []);
  const rooms = ROOMS[lens];
  React.useEffect(() => {
    let raf = 0;
    const on = () => void (raf ||= requestAnimationFrame(() => ((raf = 0), spy())));
    lock = 0;
    spy();
    addEventListener("scroll", on, { passive: true });
    addEventListener("resize", on);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener("scroll", on);
      removeEventListener("resize", on);
      chipsRow()?.querySelectorAll("[aria-current]").forEach((b) => b.removeAttribute("aria-current"));
    };
  }, [lens]);
  const groups = rooms.map((r) => {
    const fr = r.gallery ? frames[label(r)] : undefined;
    return { r, fr, items: fr ? [] : list.filter((p) => roomOf(cats(p), lens) === r) };
  });
  return (
    <div className="wsecs">
      {groups.map(({ r, fr, items }, g) => {
        // Where this room's tiles start in the page, for the cold load's first tiles and the eager ones.
        const at = groups.slice(0, g).reduce((n, x) => n + x.items.length, 0);
        const page = PAGE[r.k];
        // Cover Art is square art; a row or two of frames, the last place the "+N" that picks the room.
        const budget = cols * (cols === 2 ? 2 : 1) - 1;
        const pick: FrameItem[] = [];
        let used = 0;
        for (const f of fr ?? []) {
          const w = f.wide ? 2 : 1;
          if (used + w > budget) break;
          used += w;
          pick.push(f);
        }
        return (
          <section className="rsec" data-k={r.k} key={r.k}>
            <header className="rsh">
              <button type="button" className="wnm" onClick={() => onRoom(r)}>
                {r.name}
              </button>
              <span className="cnt lbl">{count(r)}</span>
              {page ? (
                <Link className="rgo" href={page} prefetch={false} aria-label={`${r.name} page`}>
                  {arrow}
                </Link>
              ) : null}
            </header>
            {fr ? (
              <div className={fr.every((f) => f.sq) ? "wgrid wframes square" : "wgrid wframes"}>
                {pick.map((f) => (
                  <FrameTile key={f.src} f={f} onOpen={() => setV({ list: fr, at: fr.indexOf(f) })} />
                ))}
                {fr.length > pick.length ? (
                  <button type="button" className="wt wmore" aria-label={`${r.name}, ${fr.length - pick.length} more`} onClick={() => onRoom(r)}>
                    <span className="wmn">+{fr.length - pick.length}</span>
                    {arrow}
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="wgrid">
                {(whole ? items : items.slice(0, Math.max(0, first - at))).map((p, i) => (
                  <Tile key={p.slug} p={p} first={at + i < 8} dim={second.has(p.slug)} />
                ))}
              </div>
            )}
          </section>
        );
      })}
      {v.list.length ? <FrameView list={v.list} at={v.at} onGo={go} onClose={close} /> : null}
    </div>
  );
}
