"use client";

import * as React from "react";
import Link from "next/link";
import { useClock } from "@/components/proofs/use-clock";
import { amountOwed, cardPrice, closingSoon, lookStarts, shotOrder, THUMB_W, type PublicProof } from "@/lib/proofs/proof-model";
import { ProofWall, wallOn } from "@/components/proofs/wall";
import { FrameSwipe, type Slide, type SwipeApi } from "@/components/proofs/frame-swipe";
import { useProofSwipe } from "@/lib/flags/proofswipe";
import { useGalleryNine } from "@/lib/flags/gallerynine";
import { LookBar, Rows, Strip } from "@/components/proofs/nine";
import { ProofCursor } from "@/components/proofs/cursor";
import { useGridwall } from "@/lib/proofs/gridwall";
import { looksLikeEmail, noSubscribe } from "@/lib/utils";
import { localGet, localRemove, localSet, sessionGet, sessionRemove, sessionSet } from "@/lib/storage";
import { postJson } from "@/lib/http";
import { crc32 } from "@/lib/proofs/zip";
import { TZ } from "@/lib/time-zone";
import { Icon } from "@/components/site/icon";

/* ── the client's gallery ─────────────────────────────────────────
 * The look Julian approved (mock https://claude.ai/artifact/Nn3EU21DEofuLLJyXJHtcG):
 * sticky bar with the wordmark, All and Selects, and "n / 10"; a masonry
 * grid; a selected frame gets a cyan ring and its pick number; the bottom
 * bar with the running total slides up after the first select. Selects
 * save as they change, so a reload keeps them. The watermark is in the
 * JPEGs (Lightroom bakes it in), never drawn here. Theme follows the
 * site's tokens, so light or dark follows the system.
 *
 * An email gate before the frames (any address opens it, and every pick
 * and look is logged under it for /admin), a review of the picks before
 * they go, and a walkthrough after Send in place of the bare receipt. No
 * notes. Time on the page and per-frame looks go out in one beacon every
 * 30 seconds and when the tab hides, never one request per frame.
 *
 * A tap on a photo opens it, the ring
 * picks; frames in shot order, split into looks where Lightroom sent capture times; "Selects first" on one line;
 * frame numbers and the ring black on a light corner, white on a dark one.
 * ─────────────────────────────────────────────────────────────── */

const EMAIL_STORE = "proof-email";
/** Why the gate asks for an email (`nine`). */
const SAVES = "Your picks save under this email. Stop and come back any time.";
const isEmail = (v: string) => looksLikeEmail(v.trim());

type Step = null | "review" | "done";
/** The gallery's POST jobs, one route each under `/api/proof/[token]/`. */
type Job = "track" | "send";

// The gate as the grid's own wall (components/proofs/wall.tsx) by default;
// `?proofwall=0` for the plain gate. Read on the client only.
/** A frame's address at full size, and the 800px copy the grid and the walls use. */
const frameSrc = (token: string, id: string) => `/proof/${token}/f/${encodeURIComponent(id)}`;
const thumbOf = (token: string, id: string) => `${frameSrc(token, id)}?w=${THUMB_W}`;
const ordinal = (i: number) => String(i + 1).padStart(3, "0");

/** A full-screen sheet: focus moves in, Tab stays inside, Escape closes, focus goes back to what opened it. */
function useDialog(active: boolean, close: () => void) {
  const ref = React.useRef<HTMLDivElement>(null);
  const shut = React.useRef(close);
  React.useEffect(() => {
    shut.current = close;
  });
  React.useEffect(() => {
    if (!active) return;
    const back = document.activeElement as HTMLElement | null;
    const items = () => [...(ref.current?.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]") ?? [])];
    items()[0]?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") return shut.current();
      if (e.key !== "Tab") return;
      const all = items();
      if (!all.length) return;
      const i = all.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && i <= 0) {
        e.preventDefault();
        all[all.length - 1].focus();
      } else if (!e.shiftKey && (i === -1 || i === all.length - 1)) {
        e.preventDefault();
        all[0].focus();
      }
    };
    addEventListener("keydown", k);
    return () => {
      removeEventListener("keydown", k);
      back?.focus?.();
    };
  }, [active]);
  return ref;
}

/** Whether a corner of a loaded thumbnail is light: black type there, white elsewhere. Null where canvas is missing. */
function lightCorners(img: HTMLImageElement): { no: boolean; ring: boolean } | null {
  const c = document.createElement("canvas").getContext?.("2d", { willReadFrequently: true });
  if (!c || !img.naturalWidth) return null;
  const { naturalWidth: w, naturalHeight: h } = img;
  const s = Math.max(1, Math.round(Math.min(w, h) * 0.14));
  const light = (x: number, y: number) => {
    c.drawImage(img, x, y, s, s, 0, 0, 8, 8);
    const d = c.getImageData(0, 0, 8, 8).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    return sum / (d.length / 4) > 150;
  };
  try {
    return { no: light(0, h - s), ring: light(w - s, 0) };
  } catch {
    return null;
  }
}

/** Save as they go, a beat after the last change. Skips the first render after the gate fills them in. */
function useAutosave({
  token,
  email,
  selects,
  locked,
  ready,
  setUnsaved,
  setSavedKey,
}: {
  token: string;
  email: string | null;
  selects: string[];
  locked: boolean;
  ready: boolean;
  setUnsaved: (v: boolean) => void;
  /** The picks the server holds, joined: "Saved" shows only while they are the ones on screen. */
  setSavedKey: (k: string) => void;
}) {
  const saved = React.useRef<string | null>(null);
  // The picks on their way to the server: undoing one before the answer still has to be sent.
  const flying = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!ready || !email || locked) return;
    const key = selects.join(",");
    if (saved.current === null || (saved.current === key && (flying.current === null || flying.current === key))) {
      saved.current = key;
      setSavedKey(key);
      return;
    }
    // A failed save says so in the bar and tries again on the next change.
    const t = setTimeout(() => {
      flying.current = key;
      void postJson(`/api/proof/${token}`, { email, selects }, "PATCH").then((r) => {
        if (flying.current !== key) return; // a newer save is out: its answer is the one that counts
        flying.current = null;
        if (r.ok) {
          saved.current = key;
          setSavedKey(key);
        }
        setUnsaved(!r.ok);
      });
    }, 600);
    return () => clearTimeout(t);
  }, [selects, email, token, locked, ready, setUnsaved, setSavedKey]);
}

/** The picks: what is selected (saved as it changes, never once sent), the grid's order, and "Selects first". */
function useProofSelection({
  token,
  frames,
  initial,
  email,
  ready,
  locked,
}: {
  token: string;
  frames: { id: string }[];
  initial: string[];
  email: string | null;
  ready: boolean;
  locked: boolean;
}) {
  const [selects, setSelects] = React.useState<string[]>(initial);
  const [sort, setSort] = React.useState<"shot" | "picks">("shot");
  // "Selects first" holds the picks it opened with, so a frame does not jump to the top under the finger.
  const [pinned, setPinned] = React.useState<string[]>([]);
  const [unsaved, setUnsaved] = React.useState(false);
  const [savedKey, setSavedKey] = React.useState("");
  const byId = React.useMemo(() => new Map(frames.map((f, i) => [f.id, i])), [frames]);
  // Frame indexes in the order the grid shows them; the lightbox steps through the same order.
  const seq = React.useMemo(() => {
    const all = frames.map((_, i) => i);
    if (sort !== "picks") return all;
    const top = new Set(pinned);
    return [...all.filter((i) => top.has(frames[i].id)), ...all.filter((i) => !top.has(frames[i].id))];
  }, [frames, sort, pinned]);
  const ordered = [...selects].sort((a, b) => (byId.get(a) ?? 0) - (byId.get(b) ?? 0));

  useAutosave({ token, email, selects, locked, ready, setUnsaved, setSavedKey });

  const toggle = (id: string) => {
    if (locked) return;
    setSelects((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };
  const selectsFirst = () => {
    setPinned(ordered);
    setSort("picks");
  };
  return { selects, setSelects, sort, setSort, selectsFirst, unsaved, saved: savedKey === selects.join(","), byId, seq, ordered, toggle };
}

/** Which frame is open big (an index into `frames`), stepping through the grid's order `seq`, and its keys. */
function useLightbox({ frames, seq, toggle }: { frames: { id: string }[]; seq: number[]; toggle: (id: string) => void }) {
  const [open, setOpen] = React.useState<number | null>(null);
  const nextOf = (i: number, d: 1 | -1) => seq[(seq.indexOf(i) + d + seq.length) % seq.length];
  // Lightbox keys.
  React.useEffect(() => {
    if (open === null) return;
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      if (e.key === "Escape") setOpen(null);
      if (e.key === "ArrowLeft") setOpen((i) => (i === null ? i : nextOf(i, -1)));
      if (e.key === "ArrowRight") setOpen((i) => (i === null ? i : nextOf(i, 1)));
      if (e.key === " ") {
        e.preventDefault();
        toggle(frames[open].id);
      }
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  });
  return { open, setOpen, nextOf };
}

/** Looks: ms each frame spends mostly on screen or open big; flushed with the seconds on the page. The lightbox counts as a long look. */
function useLookTracking({
  token,
  email,
  ready,
  post,
  view,
  step,
  open,
  frames,
  picks,
}: {
  /** The picks this visitor holds now, null until they are loaded or changed: each flush carries them (audit 14). */
  picks: React.RefObject<string[] | null>;
  token: string;
  email: string | null;
  ready: boolean;
  post: (job: Job, b: Record<string, unknown>) => Promise<unknown>;
  view: "all" | "selects";
  step: Step;
  open: number | null;
  frames: { id: string }[];
}) {
  const looks = React.useRef<Record<string, number>>({});
  const since = React.useRef<Map<string, number>>(new Map());
  const shown = React.useRef(0);
  const big = React.useRef<{ id: string; at: number } | null>(null);
  React.useEffect(() => {
    if (!ready || !email) return;
    // Time on the page counts from signing in, not from the gate.
    shown.current = Date.now();
    const add = (id: string, ms: number) => (looks.current[id] = (looks.current[id] ?? 0) + ms);
    const flush = (beacon = false) => {
      const now = Date.now();
      for (const [id, at] of since.current) {
        add(id, now - at);
        since.current.set(id, now);
      }
      if (big.current) {
        add(big.current.id, now - big.current.at);
        big.current.at = now;
      }
      const seconds = document.visibilityState === "visible" || beacon ? (now - shown.current) / 1000 : 0;
      shown.current = now;
      const body = { email, looks: looks.current, seconds, ...(picks.current ? { selects: picks.current } : {}) };
      looks.current = {};
      if (!seconds && !Object.keys(body.looks).length) return;
      if (beacon) navigator.sendBeacon?.(`/api/proof/${token}/track`, JSON.stringify(body));
      else void post("track", body);
    };
    const io = new IntersectionObserver(
      (es) => {
        const now = Date.now();
        for (const e of es) {
          const id = (e.target as HTMLElement).dataset.id!;
          if (e.isIntersecting) since.current.set(id, now);
          else if (since.current.has(id)) {
            add(id, now - since.current.get(id)!);
            since.current.delete(id);
          }
        }
      },
      { threshold: 0.6 },
    );
    document.querySelectorAll<HTMLElement>(".proof-cell[data-id]").forEach((el) => io.observe(el));
    const hide = () => (document.visibilityState === "hidden" ? flush(true) : (shown.current = Date.now()));
    const t = setInterval(() => flush(), 30_000);
    document.addEventListener("visibilitychange", hide);
    return () => {
      io.disconnect();
      clearInterval(t);
      document.removeEventListener("visibilitychange", hide);
      flush(true);
    };
  }, [ready, email, token, post, view, step]);

  // The lightbox counts as a long look at that frame.
  React.useEffect(() => {
    if (open === null) return;
    const id = frames[open].id;
    big.current = { id, at: Date.now() };
    return () => {
      if (big.current?.id === id) looks.current[id] = (looks.current[id] ?? 0) + Date.now() - big.current.at;
      big.current = null;
    };
  }, [open, frames]);
}

/** `notice`: Stripe could not answer on the way back from Checkout; it opens on the review step with the message. */
export function ProofGallery({ token, initial, notice }: { token: string; initial: PublicProof; notice?: string }) {
  const { included, price, balance } = initial;
  useProofSwipe(); // stamps the motion flag on <html> for the whole board, not only the viewer
  const nine = useGalleryNine();
  // The server sends frames in the client's order (`clientOrder`); a page cached from before it re-sorts the same way.
  const frames = React.useMemo(() => (initial.ordered ? initial.frames : shotOrder(initial.frames)), [initial.frames, initial.ordered]);
  const starts = React.useMemo(() => (initial.ordered ? [] : lookStarts(frames)), [frames, initial.ordered]);
  // Each look's frames, the whole gallery as one when it has no look breaks.
  const looks = React.useMemo(() => (starts.length ? starts : [0]).map((from, k) => frames.slice(from, starts[k + 1])), [frames, starts]);
  const [email, setEmail] = React.useState<string | null>(null);
  const [ready, setReady] = React.useState(initial.submitted);
  const [view, show] = React.useState<"all" | "selects">("all");
  const [tone, setTone] = React.useState<Record<string, { no: boolean; ring: boolean }>>({});
  const [step, setStep] = React.useState<Step>(initial.submitted ? "done" : notice ? "review" : null);
  const locked = step === "done";
  const [showAll, setShowAll] = React.useState(false);
  const gridRef = useDialog(showAll, () => setShowAll(false));
  const { selects, setSelects, sort, setSort, selectsFirst, unsaved, saved, byId, seq, ordered, toggle } = useProofSelection({
    token,
    frames,
    initial: initial.selects,
    email,
    ready,
    locked,
  });
  // The picks as Selects opened: one taken out there stays in its place, dimmed, until they leave, so it can go back (`nine`).
  const [kept, setKept] = React.useState<string[]>([]);
  const setView = (v: "all" | "selects") => {
    setKept(selects);
    show(v);
  };
  const { open, setOpen, nextOf } = useLightbox({ frames, seq, toggle });
  // When they sent, whether the receipt mail went out and what was paid, so the done screen says only what is true.
  const [sent, setSent] = React.useState<Sent>({ at: initial.submittedAt, mailed: initial.mailed, paid: initial.paid });
  const wall = React.useSyncExternalStore(noSubscribe, wallOn, () => false);
  const tune = useGridwall();
  // The name greets them in the header for this visit only; it is not saved or sent.
  const [hello, setHello] = React.useState<string | null>(null);
  const [opened, setOpened] = React.useState(false);
  const gridEl = React.useRef<HTMLDivElement>(null);
  // Tiles fade in as their photos arrive, once hydrated (before that the browser draws them as they come).
  const fade = React.useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  // A photo drawn before hydration shows at once. Stable, so a re-render never runs it again (wall.tsx clears data-ok to fade the first screen in together).
  const drawn = React.useCallback((el: HTMLImageElement | null) => {
    if (el?.complete && el.parentElement) el.parentElement.dataset.ok = "";
  }, []);
  // The wall stays up from the gate until it has landed, whatever the track call is doing meanwhile.
  const walling = wall && !opened && (!ready || hello !== null);
  // An overlay takes focus on open and gives it back on close; the page under it is inert.
  const overlay = React.useRef<HTMLDivElement>(null);
  const covered = open !== null || step === "review";
  const opener = React.useRef<HTMLElement | null>(null);
  // Layout effect: read the opener before the inert page drops its focus.
  React.useLayoutEffect(() => {
    if (!covered) return;
    opener.current = document.activeElement as HTMLElement | null;
    // The review with the photos first starts at its heading: its first button is under them (`nine`).
    (overlay.current?.querySelector<HTMLElement>("[data-first]") ?? overlay.current?.querySelector<HTMLElement>("button"))?.focus();
  }, [covered]);
  // The frame last open big: closing the viewer lands on it, not on the one that opened it (`nine`).
  const big = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (open !== null) big.current = frames[open].id;
  }, [open, frames]);
  React.useEffect(() => {
    if (covered || !opener.current) return;
    const cell = nine && big.current ? document.querySelector<HTMLElement>(`.proof-cell[data-id="${CSS.escape(big.current)}"]`) : null;
    if (cell) {
      cell.querySelector<HTMLElement>(".proof-open")?.focus({ preventScroll: true });
      const { top, bottom } = cell.getBoundingClientRect();
      if (top < 110 || bottom > innerHeight - 90) cell.scrollIntoView({ block: "center", behavior: "instant" });
      cell.dataset.landed = "";
      setTimeout(() => delete cell.dataset.landed, 1200);
    } else opener.current.focus();
    opener.current = null;
    big.current = null;
  }, [covered, nine]);

  const n = selects.length;
  const extra = Math.max(0, n - included);
  // The shoot balance first, then extras; a reopened gallery owes only what is new. Dollars, summed here as before.
  const owed = amountOwed({ selects, included, price, balance, paid: { amount: initial.paid } });
  const balDue = owed.balance / 100;
  const due = balDue + owed.n * price;
  const standing = !n
    ? `Nothing picked, ${included} left.`
    : n === included
      ? `All ${n} picked.`
      : `${n} picked, ${n < included ? `${included - n} left` : `${extra} extra`}.`;
  const left = leftLine({ n, included, extra, owes: owed.n * price, price });
  // The 800px copy for the grid and the walls; the lightbox keeps the whole frame.
  const thumb = (id: string) => thumbOf(token, id);
  // One array for the wall: a new one every render rebuilt the wall under its own landing (its columns and fades reset).
  const wallFrames = React.useMemo(() => frames.map((f) => ({ src: thumbOf(token, f.id), w: f.w, h: f.h })), [frames, token]);

  const post = React.useCallback(<T,>(job: Job, b: Record<string, unknown>) => postJson<T>(`/api/proof/${token}/${job}`, b), [token]);

  // Sign in every visit, the browser's autofill fills it. Clears the address older builds kept.
  // Back from Stripe in the same tab (paid, cancelled or failed): the address it left, so they are not asked again.
  React.useEffect(() => {
    localRemove(EMAIL_STORE);
    const back = sessionGet(`${EMAIL_STORE}:${token}`);
    sessionRemove(`${EMAIL_STORE}:${token}`);
    if (back && !initial.submitted) void enter(back);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  // Coming back (`nine`): the picks under this address were here, and this browser knows the frame they stopped at.
  const [back, setBack] = React.useState(false);
  const [stop, setStop] = React.useState<number | null>(null);
  // Per address, so two people on one device each keep their own place. A hash: the address itself is never stored.
  const stopKeyOf = (address: string) => `proof-at:${token}:${crc32(new TextEncoder().encode(address.trim().toLowerCase())).toString(16)}`;
  const stopKey = email ? stopKeyOf(email) : null;
  React.useEffect(() => {
    if (!nine || !ready || locked || !stopKey) return;
    const keep = () => {
      if (document.visibilityState !== "hidden") return;
      const at =
        open !== null
          ? frames[open].id
          : view === "all" && scrollY > innerHeight
            ? [...document.querySelectorAll<HTMLElement>(".proof-cell[data-id]")].find(
                (c) => c.getBoundingClientRect().bottom > innerHeight / 2,
              )?.dataset.id
            : undefined;
      // Only the frame's id, never who they are. Someone who left from the top keeps the place they had.
      if (at) localSet(stopKey, at);
    };
    document.addEventListener("visibilitychange", keep);
    return () => document.removeEventListener("visibilitychange", keep);
  }, [nine, ready, locked, open, view, frames, stopKey]);
  const resume = (i: number) => {
    const c = document.querySelector<HTMLElement>(`.proof-cell[data-id="${CSS.escape(frames[i].id)}"]`);
    c?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    c?.querySelector<HTMLElement>(".proof-open")?.focus({ preventScroll: true });
  };

  async function enter(address: string, name?: string) {
    setEmail(address);
    const r = await post<{ picks?: string[] }>("track", { email: address, kind: "open", name });
    if (!initial.submitted && r.ok && r.data?.picks) setSelects(r.data.picks);
    if (r.ok && r.data?.picks?.length) {
      setBack(true);
      setStop(byId.get(localGet(stopKeyOf(address)) ?? "") ?? null);
    }
    setReady(true);
  }

  // The picks as they stand, for the tracking flush: never the first render's, which may be another visitor's.
  const picks = React.useRef<string[] | null>(null);
  const firstSelects = React.useRef(selects);
  React.useEffect(() => {
    if (selects !== firstSelects.current) picks.current = selects;
  }, [selects]);
  useLookTracking({ token, email, ready, post, view, step, open, frames, picks });

  const review = () => {
    setStep("review");
    if (email) void post("track", { email, kind: "review" });
  };
  const finish = (done: Sent) => {
    if (stopKey) localRemove(stopKey);
    setSent(done);
    setStep("done");
    scrollTo({ top: 0 });
  };
  // The review sheet: its Escape works from the first render, the plain gate included.
  const checkout = (shown: boolean) => (
    <Checkout
      open={step === "review"}
      shown={shown}
      overlay={overlay}
      setStep={setStep}
      post={post}
      token={token}
      email={email}
      selects={selects}
      notice={notice}
      onSent={finish}
      n={n}
      included={included}
      price={price}
      extra={extra}
      balDue={balDue}
      due={due}
      ordered={ordered}
      byId={byId}
      nine={nine ? { frames, unpaid: owed.n, more: () => setView("all") } : undefined}
    />
  );

  const closes = initial.closesAt
    ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: TZ }).format(new Date(initial.closesAt))
    : null;
  // The last days say so. Read after mount: the server and the phone can disagree near midnight.
  const clock = useClock();
  const soon = clock ? closingSoon(initial.closesAt, clock) : null;
  const until = closes
    ? soon !== null
      ? ` · Closes ${closes} · ${soon} ${soon === 1 ? "day" : "days"} left`
      : ` · Open until ${closes}`
    : "";

  if (!ready && !wall)
    return (
      <div className="proof" data-nine={nine || undefined}>
        <Top view={view} setView={setView} n={0} included={included} due={0} hideTabs />
        <Gate
          frames={frames.slice(0, 12).map((f) => thumb(f.id))}
          count={frames.length}
          sub={initial.subhead}
          note={nine ? SAVES : undefined}
          onEnter={(name, address) => {
            setHello(name.split(/\s+/)[0]);
            enter(address, name);
          }}
        />
        {checkout(false)}
      </div>
    );

  if (step === "done") {
    const { paid } = sent;
    const sentOn = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(sent.at ? new Date(sent.at) : new Date());
    return (
      <div className="proof" data-nine={nine || undefined}>
        <Top view={view} setView={setView} n={n} included={included} due={0} hideTabs />
        <div className="proof-done">
          <div className="proof-side">
            <div>
              <p className="proof-lab">Sent · {sentOn}</p>
              <h1>Selects are in.</h1>
            </div>
            <div className="proof-thumbs">
              {ordered.slice(0, 5).map((id) => (
                // eslint-disable-next-line @next/next/no-img-element -- private frame
                <img key={id} src={thumb(id)} alt={`Frame ${(byId.get(id) ?? 0) + 1}`} />
              ))}
              {n > 5 ? <span>+{n - 5}</span> : null}
            </div>
            {/* Opens them as a photo grid, never a list in the side column. */}
            <button type="button" className="proof-vs" onClick={() => setShowAll(true)}>
              View your {n} {n === 1 ? "select" : "selects"} →
            </button>
          </div>
          <div className="proof-side">
            <ol className="proof-steps">
              <li data-on>
                <span>01</span>
                <b>Received</b>
                <p>
                  {n} {n === 1 ? "frame" : "frames"}.{sent.mailed ? " A copy is in your inbox." : ""}
                </p>
              </li>
              <li>
                <span>02</span>
                <b>Editing</b>
                <p>I retouch each select by hand.</p>
              </li>
              <li data-dim>
                <span>03</span>
                <b>Delivery</b>
                <p>Full-resolution finals by email, with a link to download them all.</p>
              </li>
            </ol>
            {paid ? (
              <div className="proof-paid">
                <p className="proof-lab">Paid</p>
                {balance ? (
                  <p>
                    <span>Shoot balance</span>
                    <b>${balance}</b>
                  </p>
                ) : null}
                {paid > balance * 100 ? (
                  <p>
                    <span>
                      {price ? Math.round((paid / 100 - balance) / price) : 0} extra × ${price}
                    </span>
                    <b>${(paid / 100 - balance).toFixed(0)}</b>
                  </p>
                ) : null}
                <p>
                  <span>Total</span>
                  <b>${(paid / 100).toFixed(0)} ✓</b>
                </p>
                <p className="proof-mu">
                  {initial.paidPending
                    ? "Bank payment through Stripe. It clears in about 4 business days; nothing else to do."
                    : `Paid through Stripe.${sent.mailed ? " The receipt is in your inbox." : ""}`}
                </p>
              </div>
            ) : null}
            <p className="proof-mu">
              Questions? <a href="mailto:hello@juliangigola.com">hello@juliangigola.com</a>
            </p>
          </div>
        </div>
        {showAll ? (
          <div ref={gridRef} className="proof-over" role="dialog" aria-modal="true" aria-label="Your selects">
            <div className="proof-rhead">
              <div>
                <p className="proof-lab">Your selects</p>
                <h1>
                  {n} {n === 1 ? "frame" : "frames"}.
                </h1>
              </div>
              <div className="proof-acts">
                <button type="button" className="proof-btn ghost" onClick={() => setShowAll(false)}>
                  Back
                </button>
              </div>
            </div>
            <div className="proof-rgrid">
              {ordered.map((id) => (
                <div key={id}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- private frame */}
                  <img src={thumb(id)} loading="lazy" decoding="async" alt={`Frame ${(byId.get(id) ?? 0) + 1}`} />
                  <i>{ordinal(byId.get(id) ?? 0)}</i>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  const greeting =
    nine && back
      ? `Welcome back${hello ? `, ${hello}` : ""}. ${standing}`
      : hello
        ? `Hi ${hello}, pick your proofs below.`
        : "Pick your proofs.";
  const resumeLine =
    nine && back && stop !== null ? (
      <button type="button" className="g9-resume" onClick={() => resume(stop)}>
        Go to where you stopped, frame {ordinal(stop)}
      </button>
    ) : null;
  /** Selects swaps a frame's heart for Put back, and back again: the keyboard stays on that frame. */
  const refocus = (from: HTMLElement, to: string) => {
    const c = from.closest(".proof-cell");
    requestAnimationFrame(() => c?.querySelector<HTMLElement>(to)?.focus({ preventScroll: true }));
  };
  /** One photo of the grid: it opens on a tap, its corner picks it. `k` is its place on the page; `box` its size in a row (`nine`). */
  const cell = (i: number, k: number, box?: React.CSSProperties) => {
    const f = frames[i];
    const at = selects.indexOf(f.id);
    const gone = nine && view === "selects" && at < 0;
    return (
      <div
        data-id={f.id}
        key={f.id}
        style={box}
        className="proof-cell"
        data-on={at >= 0 || undefined}
        data-gone={gone || undefined}
        data-light-no={tone[f.id]?.no || undefined}
        data-light-ring={tone[f.id]?.ring || undefined}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- private frames from the Worker, not the image CDN */}
        <img
          src={thumb(f.id)}
          alt=""
          loading={k < 8 ? "eager" : "lazy"}
          width={f.w || undefined}
          height={f.h || undefined}
          draggable={false}
          ref={drawn}
          onError={(e) => e.currentTarget.parentElement?.setAttribute("data-ok", "")}
          onLoad={(e) => {
            // Decoded, then the tile fades in (proof.css `.proof-cell[data-ok]`).
            const el = e.currentTarget;
            void el
              .decode()
              .catch(() => {})
              .then(() => el.parentElement?.setAttribute("data-ok", ""));
            const c = lightCorners(e.currentTarget);
            if (c) setTone((t) => ({ ...t, [f.id]: c }));
          }}
        />
        {/* The photo opens; the ring picks. */}
        <button type="button" className="proof-open" aria-label={`Open frame ${i + 1}`} onClick={() => setOpen(i)} />
        <span className="proof-no">
          {ordinal(i)}
          {f.file ? ` · ${f.file}` : ""}
        </span>
        <button
          type="button"
          className="proof-mark"
          aria-pressed={at >= 0}
          aria-label={`${nine ? "Pick" : "Select"} frame ${i + 1}`}
          hidden={gone || undefined}
          onClick={(e) => {
            // The heart beats only for a pick made here, never for picks restored on load (icons.css).
            e.currentTarget.dataset.beat = "";
            toggle(f.id);
            if (nine && view === "selects") refocus(e.currentTarget, ".g9-undo");
          }}
        >
          <Icon name="heart" />
          <i>{at >= 0 ? at + 1 : ""}</i>
        </button>
        {gone ? (
          <button
            type="button"
            className="g9-undo"
            aria-label={`Put frame ${i + 1} back`}
            onClick={(e) => {
              toggle(f.id);
              refocus(e.currentTarget, ".proof-mark");
            }}
          >
            Put back
          </button>
        ) : null}
      </div>
    );
  };

  return (
    <div
      className="proof"
      data-nine={nine || undefined}
      data-wall={wall ? (!walling ? "on" : hello === null ? "gate" : "settle") : undefined}
    >
      <ProofCursor />
      <div inert={covered || walling || undefined}>
        <Top view={view} setView={setView} n={n} included={included} due={due} left={nine ? left : undefined} />

        {nine && view === "selects" && (n || kept.length) ? null : wall ? (
          <div className="proof-intro">
            <p className="proof-lab">
              Proofs · {frames.length} frames · {included} included
              {nine && price ? ` · $${price} each after that` : ""}
              {until}
            </p>
            {/* Sized for the greeting from the start (--len), so the line that swaps in on Open proofs does not move the grid. */}
            {/* Held back until their picks are in, so a returning client is never greeted as new (`nine`). */}
            <h1 style={{ "--len": 38, visibility: nine && !ready ? "hidden" : undefined } as React.CSSProperties}>{greeting}</h1>
            {resumeLine ?? (
              <p className="proof-hint">
                {nine ? "Tap the heart to pick a frame." : "Tap the ring to select a frame."} Tap the photo to see it large.
              </p>
            )}
          </div>
        ) : (
          <div className="proof-intro">
            <p className="proof-lab">
              Proofs{nine && price ? ` · $${price} each after ${included}` : ""}
              {until}
            </p>
            <h1>{greeting}</h1>
            {resumeLine ?? (
              <p className="proof-hint">
                {nine ? "Tap the heart to pick a frame." : "Tap the ring to select a frame."} Tap the photo to see it large.
              </p>
            )}
          </div>
        )}

        {view === "all" ? (
          <>
            {nine ? null : (
              <nav className="proof-sort" aria-label="Order">
                <button type="button" aria-pressed={sort === "shot"} onClick={() => setSort("shot")}>
                  {starts.length ? "Looks" : "In order"}
                </button>
                <button type="button" aria-pressed={sort === "picks"} disabled={!n} onClick={selectsFirst}>
                  Selects first
                </button>
              </nav>
            )}
            <div
              className="proof-grid"
              ref={gridEl}
              data-fade={fade || undefined}
              style={tune?.cols ? { gridTemplateColumns: `repeat(${tune.cols},minmax(0,1fr))` } : undefined}
            >
              {nine
                ? looks.map((l, k) => (
                    <section key={k} data-look={starts.length ? k : undefined}>
                      {starts.length ? (
                        <LookBar at={k} count={looks.length} size={l.length} picked={l.filter((f) => selects.includes(f.id)).length} />
                      ) : null}
                      <Rows items={l}>{(f, box) => cell(byId.get(f.id)!, byId.get(f.id)!, box)}</Rows>
                    </section>
                  ))
                : seq.map((i, k) => {
                    const f = frames[i];
                    const look = sort === "shot" ? starts.indexOf(i) : -1;
                    const size = look < 0 ? 0 : (starts[look + 1] ?? frames.length) - i;
                    const picked = look < 0 ? 0 : frames.slice(i, i + size).filter((x) => selects.includes(x.id)).length;
                    return (
                      <React.Fragment key={f.id}>
                        {look >= 0 ? (
                          <p className="proof-look">
                            <b>Look {look + 1}</b>
                            <span>
                              {size} · {picked} picked
                            </span>
                          </p>
                        ) : null}
                        {cell(i, k)}
                      </React.Fragment>
                    );
                  })}
            </div>
          </>
        ) : (
          <div className="proof-sel">
            {!n && !(nine && kept.length) ? (
              <p className="proof-empty">No selects yet.</p>
            ) : nine ? (
              <div className="proof-grid">
                <h1 className="g9-sum">{standing}</h1>
                {looks.map((l, k) => {
                  const mine = l.filter((f) => selects.includes(f.id) || kept.includes(f.id));
                  return mine.length ? (
                    <section key={k}>
                      {starts.length ? (
                        <p className="proof-look">
                          <b>Look {k + 1}</b>
                          <span>
                            {l.filter((f) => selects.includes(f.id)).length} of {l.length}
                          </span>
                        </p>
                      ) : null}
                      <Rows items={mine} scale={0.85}>
                        {(f, box) => cell(byId.get(f.id)!, 0, box)}
                      </Rows>
                    </section>
                  ) : null;
                })}
              </div>
            ) : (
              <>
                <p className="proof-x">
                  {n} selected ·{" "}
                  {n > included ? `${extra} past the ${included} included` : `${included - n} left of the ${included} included`}
                </p>
                {ordered.map((id) => {
                  const i = byId.get(id) ?? 0;
                  return (
                    <div className="proof-srow" key={id}>
                      <button type="button" onClick={() => setOpen(i)} aria-label={`Open frame ${i + 1}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- private frame */}
                        <img src={thumb(id)} loading="lazy" decoding="async" alt="" />
                      </button>
                      <div>
                        <p className="proof-fn">{ordinal(i)}</p>
                      </div>
                      <button type="button" className="proof-rm" aria-label={`Remove frame ${i + 1}`} onClick={() => toggle(id)}>
                        Remove
                      </button>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        )}

        <div className="proof-bar" data-empty={!n || undefined}>
          <p className="proof-sum">
            <span className="proof-sum-l">
              {nine ? (
                <>
                  <b>{n} picked</b> · {left}
                  {balDue ? ` · $${balDue} balance` : ""}
                </>
              ) : (
                <>
                  <b>{n} selected</b> · {included} included · {extra} extra{balDue ? ` · $${balDue} balance` : ""} · <b>${due}</b>
                </>
              )}
            </span>
            {/* A phone gets one row: the count and the total, then Send (the header's Selects tab replaces View selects). */}
            <span className="proof-sum-s">
              {nine ? (
                <b>{left}</b>
              ) : (
                <>
                  <b>{n}</b> / {included} · ${due}
                </>
              )}
            </span>
            {unsaved ? (
              <span className="proof-unsaved" role="status">
                Not saved. Check your connection.
              </span>
            ) : nine ? (
              <span className="g9-save">{saved ? "Saved" : "Saving"}</span>
            ) : null}
          </p>
          <div className="proof-acts">
            <button
              type="button"
              className="proof-btn ghost proof-vsel"
              onClick={() => {
                setView(view === "all" ? "selects" : "all");
                scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              {view === "all" ? "View selects" : "Back to all"}
            </button>
            <button type="button" className="proof-btn" disabled={!n} onClick={review}>
              {nine ? `Review ${n} ${n === 1 ? "pick" : "picks"}` : due ? `Send selects · Pay $${due}` : "Send selects"}
            </button>
          </div>
        </div>
      </div>

      {walling ? (
        <ProofWall
          frames={wallFrames}
          sub={initial.subhead}
          note={nine ? SAVES : undefined}
          grid={gridEl}
          tune={tune}
          isEmail={isEmail}
          onAccept={(name, address) => {
            setHello(name.split(/\s+/)[0]);
            enter(address, name);
          }}
          onDone={() => setOpened(true)}
        />
      ) : null}

      <Lightbox
        open={open}
        setOpen={setOpen}
        nextOf={nextOf}
        seq={seq}
        frames={frames}
        token={token}
        selects={selects}
        toggle={toggle}
        n={n}
        included={included}
        overlay={overlay}
        nine={nine ? { starts, left } : undefined}
      />

      {checkout(true)}
    </div>
  );
}

/** The open frame at full size: arrows, keys and a swipe step through the grid's order; the button picks it. */
function Lightbox({
  open,
  setOpen,
  nextOf,
  seq,
  frames,
  token,
  selects,
  toggle,
  n,
  included,
  overlay,
  nine,
}: {
  open: number | null;
  setOpen: (i: number | null) => void;
  nextOf: (i: number, d: 1 | -1) => number;
  seq: number[];
  frames: { id: string; w?: number; h?: number }[];
  token: string;
  selects: string[];
  toggle: (id: string) => void;
  n: number;
  included: number;
  overlay: React.RefObject<HTMLDivElement | null>;
  /** The look strip, the zoom and the count in words: where each look starts, and "6 left". */
  nine?: { starts: number[]; left: string };
}) {
  const swipe = React.useRef<number | null>(null);
  const swiping = useProofSwipe();
  const api = React.useRef<SwipeApi>(null);
  if (open === null) return null;
  const at = seq.indexOf(open);
  const look = nine ? nine.starts.findLastIndex((s) => s <= open) : -1;
  const from = look < 0 ? 0 : nine!.starts[look];
  const to = (look < 0 ? undefined : nine!.starts[look + 1]) ?? frames.length;
  const on = selects.includes(frames[open].id);
  const slide = (i: number | undefined): Slide | null =>
    i === undefined
      ? null
      : {
          key: frames[i].id,
          node: nine ? (
            // The grid's copy, already here, shows under the big one until it arrives.
            // eslint-disable-next-line @next/next/no-img-element -- private frame
            <img
              src={frameSrc(token, frames[i].id)}
              alt={`Frame ${i + 1}`}
              width={frames[i].w || undefined}
              height={frames[i].h || undefined}
              draggable={false}
              style={{ background: `url("${thumbOf(token, frames[i].id)}") center / contain no-repeat` }}
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- private frame
            <img src={frameSrc(token, frames[i].id)} alt={`Frame ${i + 1}`} draggable={false} />
          ),
        };
  return (
    <div className="proof-lb" ref={overlay} role="dialog" aria-modal="true" aria-label={`Frame ${open + 1}`}>
      <div className="proof-lt">
        <span>{look >= 0 ? `Look ${look + 1} · ${open - from + 1} of ${to - from}` : `${ordinal(open)} / ${frames.length}`}</span>
        <button type="button" className="proof-close" onClick={() => (swiping ? api.current?.close() : setOpen(null))}>
          Close
        </button>
      </div>
      {swiping ? (
        <FrameSwipe
          prev={slide(seq[at - 1])}
          cur={slide(open)!}
          next={slide(seq[at + 1])}
          onStep={(d) => setOpen(nextOf(open, d))}
          onClose={() => setOpen(null)}
          room={overlay}
          api={api}
          zoom={!!nine}
        >
          <button type="button" className="proof-arr l" aria-label="Previous" onClick={() => api.current?.go(-1)}>
            &larr;
          </button>
          <button type="button" className="proof-arr r" aria-label="Next" onClick={() => api.current?.go(1)}>
            &rarr;
          </button>
        </FrameSwipe>
      ) : (
        <div
          className="proof-li"
          onTouchStart={(e) => (swipe.current = e.touches[0].clientX)}
          onTouchEnd={(e) => {
            const dx = e.changedTouches[0].clientX - (swipe.current ?? e.changedTouches[0].clientX);
            if (Math.abs(dx) > 50) setOpen(nextOf(open, dx < 0 ? 1 : -1));
            swipe.current = null;
          }}
        >
          <button type="button" className="proof-arr l" aria-label="Previous" onClick={() => setOpen(nextOf(open, -1))}>
            &larr;
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element -- private frame */}
          <img src={frameSrc(token, frames[open].id)} alt={`Frame ${open + 1}`} />
          <button type="button" className="proof-arr r" aria-label="Next" onClick={() => setOpen(nextOf(open, 1))}>
            &rarr;
          </button>
        </div>
      )}
      {nine ? (
        <Strip frames={frames} from={from} to={to} open={open} selects={selects} thumb={(id) => thumbOf(token, id)} onOpen={setOpen} />
      ) : null}
      <div className="proof-lf">
        <span>{nine ? (n ? `${n} picked · ${nine.left}` : nine.left) : `${n} / ${included} selected`}</span>
        <button
          type="button"
          className={`proof-btn${on ? " ghost" : ""}`}
          aria-pressed={nine ? on : undefined}
          aria-label={nine ? `Pick frame ${open + 1}` : undefined}
          onClick={() => toggle(frames[open].id)}
        >
          {nine ? (on ? "Picked ✓" : "Pick") : on ? "Selected ✓" : "Select"}
        </button>
      </div>
    </div>
  );
}

type Sent = { at: string | null; mailed: boolean; paid: number };

/** The review sheet before Send: the total, bank or card on Stripe, and the picks. Holds the payment's state while it is closed. */
function Checkout({
  open,
  shown,
  overlay,
  setStep,
  post,
  token,
  email,
  selects,
  notice,
  onSent,
  n,
  included,
  price,
  extra,
  balDue,
  due,
  ordered,
  byId,
  nine,
}: {
  /** The review step, which Escape leaves. */
  open: boolean;
  /** False behind the plain gate: the sheet waits for the grid. */
  shown: boolean;
  overlay: React.RefObject<HTMLDivElement | null>;
  setStep: (s: Step) => void;
  post: <T>(job: Job, b: Record<string, unknown>) => ReturnType<typeof postJson<T>>;
  token: string;
  email: string | null;
  selects: string[];
  notice?: string;
  onSent: (s: Sent) => void;
  n: number;
  included: number;
  price: number;
  extra: number;
  balDue: number;
  due: number;
  ordered: string[];
  byId: Map<string, number>;
  /** The photos first, then what sending means: every frame with its size, what the extras still cost, and the way back to pick more. */
  nine?: { frames: { id: string; w?: number; h?: number }[]; unpaid: number; more: () => void };
}) {
  const [busy, setBusy] = React.useState(false);
  const [via, setVia] = React.useState<"bank" | "card">("bank");
  const [error, setError] = React.useState<string | null>(notice ?? null);
  // Escape leaves the review sheet, as it closes the lightbox.
  React.useEffect(() => {
    if (!open || busy) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setStep(null);
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [open, busy, setStep]);

  async function send(method: "bank" | "card" = "bank") {
    setBusy(true);
    setVia(method);
    setError(null);
    const r = await post<{ checkout?: string; done?: boolean; paid?: number; submittedAt?: string | null; mailed?: boolean }>("send", {
      email,
      selects,
      method,
    });
    const out = r.ok ? r.data : null;
    setBusy(false);
    if (out?.checkout) {
      if (email) sessionSet(`${EMAIL_STORE}:${token}`, email);
      return void (location.href = out.checkout);
    }
    if (!out?.done) return setError((!r.ok && r.error) || "That did not go through. Try again.");
    onSent({ paid: out.paid ?? 0, at: out.submittedAt ?? new Date().toISOString(), mailed: !!out.mailed });
  }

  if (!open || !shown) return null;
  const thumb = (id: string) => thumbOf(token, id);
  const payment = (
    <>
      {due ? (
        <div className="proof-pay">
          <button type="button" className="proof-opt" data-main disabled={busy} onClick={() => send("bank")}>
            <span>
              <b>{busy && via === "bank" ? "Opening Stripe" : "Pay by bank"}</b>
              <small>Sign in to your bank on Stripe. Clears in about 4 business days.</small>
            </span>
            <span className="proof-amt">
              <s>${cardPrice(due * 100) / 100}</s> ${due}
              <i>Save ${cardPrice(due * 100) / 100 - due} · No card processing cost</i>
            </span>
          </button>
          <button type="button" className="proof-opt" disabled={busy} onClick={() => send("card")}>
            <span>
              <b>{busy && via === "card" ? "Opening Stripe" : "Pay by card"}</b>
              <small>Visa, Mastercard, Amex or Apple Pay.</small>
            </span>
            <span className="proof-amt">
              ${cardPrice(due * 100) / 100}
              <i data-mu>Includes card processing</i>
            </span>
          </button>
          <p className="proof-secure">
            <Icon name="lock" />
            Checkout on Stripe. I never see your card or bank details.
          </p>
        </div>
      ) : null}
      {error ? (
        <p className="proof-err" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
  if (nine) {
    const free = included - n;
    return (
      <div className="proof-over" ref={overlay} role="dialog" aria-modal="true" aria-label="Review your selects">
        <div className="proof-rhead">
          <div>
            <p className="proof-lab">Your selects</p>
            <h1 data-first="" tabIndex={-1}>
              {n} {n === 1 ? "frame" : "frames"}.
            </h1>
          </div>
        </div>
        <div className="g9-rev">
          <Rows items={ordered.flatMap((id) => nine.frames[byId.get(id) ?? -1] ?? [])} target={innerWidth > 520 ? 210 : 120}>
            {(f, box) => (
              // eslint-disable-next-line @next/next/no-img-element -- private frame
              <img key={f.id} src={thumb(f.id)} style={box} loading="lazy" decoding="async" alt={`Frame ${(byId.get(f.id) ?? 0) + 1}`} />
            )}
          </Rows>
          <div className="g9-rcpt">
            <p className="g9-say">
              {free > 0 ? `You still have ${free} included. ` : ""}Your picks lock when you {due ? "pay" : "send"}.
            </p>
            <dl>
              {balDue ? (
                <div>
                  <dt>Shoot balance</dt>
                  <dd>${balDue}</dd>
                </div>
              ) : null}
              <div>
                <dt>
                  {Math.min(n, included)} of {included} included
                </dt>
                <dd>$0</dd>
              </div>
              {extra ? (
                <div>
                  <dt>
                    {extra} extra at ${price}
                    {nine.unpaid < extra ? `, ${extra - nine.unpaid} paid before` : ""}
                  </dt>
                  <dd>${nine.unpaid * price}</dd>
                </div>
              ) : null}
              <div>
                <dt>To pay</dt>
                <dd>${due}</dd>
              </div>
            </dl>
            {payment}
            <div className="proof-acts">
              <button
                type="button"
                className="proof-btn ghost"
                onClick={() => {
                  if (free > 0) nine.more();
                  setStep(null);
                }}
              >
                {free > 0 ? `Pick ${free} more` : "Back to frames"}
              </button>
              {due ? null : (
                <button type="button" className="proof-btn" disabled={busy} onClick={() => send()}>
                  {busy ? "Sending" : `Send ${n}`}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="proof-over" ref={overlay} role="dialog" aria-modal="true" aria-label="Review your selects">
      <div className="proof-rhead">
        <div>
          <p className="proof-lab">Your selects</p>
          <h1>
            {n} {n === 1 ? "frame" : "frames"}.
          </h1>
        </div>
        <div className="proof-acts">
          <button type="button" className="proof-btn ghost" onClick={() => setStep(null)}>
            Back to frames
          </button>
          {due ? null : (
            <button type="button" className="proof-btn" disabled={busy} onClick={() => send()}>
              {busy ? "Sending" : `Send ${n} ${n === 1 ? "select" : "selects"}`}
            </button>
          )}
        </div>
      </div>
      <p className="proof-lock">Selects lock once you send.</p>
      <p className="proof-rsum">
        {balDue ? <span>Shoot balance ${balDue}</span> : null}
        <span>{Math.min(n, included)} included</span>
        {extra ? (
          <span>
            {extra} extra × ${price}
          </span>
        ) : null}
        <b>{due ? `$${due}` : "Nothing to pay"}</b>
      </p>
      {payment}
      <div className="proof-rgrid">
        {ordered.map((id) => (
          <div key={id}>
            {/* eslint-disable-next-line @next/next/no-img-element -- private frame */}
            <img src={thumb(id)} loading="lazy" decoding="async" alt={`Frame ${(byId.get(id) ?? 0) + 1}`} />
            <i>{ordinal(byId.get(id) ?? 0)}</i>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Where the picks stand, in words: "6 left", "All 10 picked", "2 extra, $50". */
function leftLine({ n, included, extra, owes, price }: { n: number; included: number; extra: number; owes: number; price: number }) {
  if (n < included) return `${included - n} left`;
  if (!n) return "Nothing picked yet";
  if (!extra) return `All ${included} picked`;
  // A reopened gallery can hold extras that were paid before.
  return `${extra} extra${price ? (owes ? `, $${owes}` : ", paid") : ""}`;
}

function Top({
  view,
  setView,
  n,
  included,
  due,
  hideTabs,
  left,
}: {
  view: "all" | "selects";
  setView: (v: "all" | "selects") => void;
  n: number;
  included: number;
  due: number;
  hideTabs?: boolean;
  /** "6 left" in place of "4 / 10" (`nine`). */
  left?: string;
}) {
  return (
    <header className="proof-top">
      <Link className="proof-word" href="/">
        Julian Gigola
      </Link>
      {hideTabs ? (
        <span />
      ) : (
        <nav className="proof-tabs" aria-label="Frames">
          <button type="button" aria-pressed={view === "all"} data-on={view === "all" || undefined} onClick={() => setView("all")}>
            All
          </button>
          <button
            type="button"
            aria-pressed={view === "selects"}
            data-on={view === "selects" || undefined}
            onClick={() => setView("selects")}
          >
            Selects{" "}
            <span className="proof-pill" data-on={n > 0 || undefined}>
              {n}
            </span>
          </button>
        </nav>
      )}
      {/* The count only while picking: "0 / 10" before the gate opens, or "12 / 10" after the send, says nothing. */}
      {hideTabs ? null : (
        <p className="proof-meta" data-over={due > 0 || undefined}>
          {left ? (
            <b>{left}</b>
          ) : (
            <>
              <b>{n}</b> / {included}
              {due ? ` · +$${due}` : ""}
            </>
          )}
        </p>
      )}
    </header>
  );
}

/** Before the frames: any email opens the gallery, and picks are kept under it. */
function Gate({
  frames,
  count,
  sub,
  note,
  onEnter,
}: {
  frames: string[];
  count: number;
  sub?: string | null;
  /** The card's last line; "Keep track of your favorites." when not given. */
  note?: string;
  onEnter: (name: string, email: string) => void;
}) {
  const [name, setName] = React.useState("");
  const [value, setValue] = React.useState("");
  const [bad, setBad] = React.useState<string | null>(null);
  return (
    <div className="proof-gate">
      <div className="proof-wall" aria-hidden="true">
        {frames.map((u, i) => (
          // eslint-disable-next-line @next/next/no-img-element -- private frame, blurred behind the gate
          <img key={i} src={u} alt="" />
        ))}
      </div>
      {/* No `name` on the fields: a tap before the script runs submits natively, and would put the client's name and email in the URL. */}
      <form
        className="proof-card"
        onSubmit={(e) => {
          e.preventDefault();
          const who = name.trim().replace(/\s+/g, " ");
          if (!who) setBad("Add your name.");
          else if (!isEmail(value)) setBad("That email does not look right.");
          else onEnter(who, value.trim());
        }}
      >
        <div>
          <p className="proof-lab">Proofs · {count} frames</p>
          <h1>Pick your proofs.</h1>
          {sub ? <p className="proof-sub">{sub}</p> : null}
        </div>
        <label>
          <span className="proof-lab">Your name</span>
          <input
            autoComplete="name"
            required
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setBad(null);
            }}
            aria-invalid={bad === "Add your name." || undefined}
          />
        </label>
        <label>
          <span className="proof-lab">Your email</span>
          <input
            type="email"
            inputMode="email"
            autoComplete="email"
            required
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setBad(null);
            }}
            aria-invalid={(!!bad && bad !== "Add your name.") || undefined}
          />
        </label>
        {bad ? (
          <p className="proof-err" role="alert">
            {bad}
          </p>
        ) : null}
        <button type="submit" className="proof-btn" data-off={!name.trim() || !isEmail(value) || undefined}>
          Open proofs
        </button>
        <p className="proof-mu">{note ?? "Keep track of your favorites."}</p>
      </form>
    </div>
  );
}
