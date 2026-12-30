"use client";

/* ── /delivery/<id>: the client's finished photos ─────────────────
 * The proof gallery becomes the delivery. Its gate
 * is the proof's wall: the top picks (five stars in Lightroom,
 * else every final) drifting under a card asking name and email; the split
 * gate stays behind `?proofwall=0`. Any email opens it and every download
 * is logged under it. Finals with a model (a delivery published from a
 * Lightroom collection set, one collection per model, named as the label)
 * get a By model view: a card per model with its own zip (`/zip?m=<label>`),
 * and an All photos view. Then the finals at
 * 800px in the grid and 2000px in the lightbox. Save gets one full-size
 * JPEG, Save for web the 2000px copy; Download all gets one zip. Same proof.css as the proof gallery.
 * On an iPhone or iPad, Save to Photos sends the 2000px copies to the share sheet (30 a tap), whose "Save Images"
 * reaches Photos; Select picks photos by tap and saves only those. A zip there only reaches Files.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import Link from "next/link";
import { useClock } from "@/components/proofs/use-clock";
import { closingSoon, modelLabel, type PublicDelivery } from "@/lib/proofs/proof-model";
import { ProofCursor } from "@/components/proofs/cursor";
import { ProofWall, wallOn } from "@/components/proofs/wall";
import { FrameSwipe, type Slide, type SwipeApi } from "@/components/proofs/frame-swipe";
import { useProofSwipe } from "@/lib/flags/proofswipe";
import { useGalleryNine } from "@/lib/flags/gallerynine";
import { useGridwall } from "@/lib/proofs/gridwall";
import { isEmail, noSubscribe, pad } from "@/lib/utils";
import { TZ } from "@/lib/time-zone";
import { Icon } from "@/components/site/icon";
import { localGet, localSet } from "@/lib/storage";
import { GOOGLE_REVIEW } from "@/lib/reviews";
import { CompCards, CompReady, type CompProps } from "@/components/proofs/comp-cards";

const size = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);
/** A frame's place, counted from 1: index 0 is "01". */
const ordinal = (i: number) => pad(i + 1);

/** The delivery's door: the cover photo beside (or above) a header, a line and the email. */
function SplitGate({
  cover,
  sub,
  subhead,
  onEnter,
}: {
  cover: string;
  sub: string;
  subhead?: string | null;
  onEnter: (email: string) => void;
}) {
  const [value, setValue] = React.useState("");
  const [bad, setBad] = React.useState(false);
  return (
    <div className="dlv-gate">
      <div className="dlv-photo">
        {/* eslint-disable-next-line @next/next/no-img-element -- private final, 2000px copy */}
        <img src={cover} alt="" />
      </div>
      {/* No `name` on the field: a tap before the script runs would put the address in the URL. */}
      <form
        className="dlv-side"
        onSubmit={(e) => {
          e.preventDefault();
          if (isEmail(value)) onEnter(value.trim());
          else setBad(true);
        }}
      >
        <Link className="proof-word" href="/">
          Julian Gigola
        </Link>
        <div>
          <h1>Your photos.</h1>
          {subhead ? <p className="proof-sub">{subhead}</p> : null}
          <p className="proof-mu">{sub}</p>
        </div>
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
              setBad(false);
            }}
            aria-invalid={bad || undefined}
          />
        </label>
        {bad ? (
          <p className="proof-err" role="alert">
            That email does not look right.
          </p>
        ) : null}
        <button type="submit" className="proof-btn" data-off={!isEmail(value) || undefined}>
          Open photos
        </button>
      </form>
    </div>
  );
}

type Final = PublicDelivery["finals"][number];
/** An iPhone or iPad whose share sheet takes files: its "Save Images" is the one way into Photos. Android saves a download to its gallery by itself. */
const readPhone = () =>
  (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) &&
  !!navigator.canShare?.({ files: [new File([], "a.jpg", { type: "image/jpeg" })] });
// Under the zip button, not in it: the long label ran off a phone screen.
const BIG_HINT = "Full size is best on a computer.";
const FILES_HINT = "The zip is in Files, under Downloads. Tap it, select all, then Share and Save Images.";
/** Photos per share sheet: about 45 MB of 2000px copies held at once. */
const BATCH = 30;

/** Save to Photos and the zip, side by side on a phone. The save button widens to fit a long label ("Photos downloading…")
 *  and the zip button gives up the room, on a spring (`.dlv-pair` in proof.css); short labels keep equal halves. */
function PhotosPair({
  label,
  done,
  disabled,
  alt = "Full size zip",
  onSave,
  onZip,
}: {
  label: string;
  done?: boolean;
  disabled?: boolean;
  /** The second button: the zip, or All / None in Select. */
  alt?: string;
  onSave: () => void;
  onZip: () => void;
}) {
  const row = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const r = row.current;
    if (!r) return;
    const fit = () => {
      // read fresh each time: the keyed label is replaced on every change, and fonts may land after it is gone
      const t = r.querySelector<HTMLElement>(".dlv-lbl");
      if (!t?.parentElement) return;
      const pad = getComputedStyle(t.parentElement);
      const room = r.clientWidth - 8; // the 8px gap
      const want = t.offsetWidth + parseFloat(pad.paddingLeft) + parseFloat(pad.paddingRight) + 2;
      // never under half, and the zip keeps 120px for its own label
      r.style.setProperty("--a", `${Math.round(Math.max(room / 2, Math.min(want, room - 120)))}px`);
    };
    fit();
    document.fonts?.ready.then(fit);
    const ro = new ResizeObserver(fit);
    ro.observe(r);
    return () => ro.disconnect();
  }, [label]);
  return (
    <div className="dlv-pair" ref={row}>
      <button type="button" className="proof-btn" data-done={done || undefined} disabled={disabled} onClick={onSave}>
        {/* keyed: a new label rises in */}
        <span key={label} className="dlv-lbl">
          {label}
        </span>
      </button>
      <button type="button" className="proof-btn ghost" onClick={onZip}>
        {alt}
      </button>
    </div>
  );
}
const day = (s: string) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: TZ }).format(new Date(s));

export function DeliveryGallery({
  id,
  initial,
  comp,
  first,
}: {
  id: string;
  initial: PublicDelivery;
  comp?: CompProps["comp"] | null;
  /** The client's first name, for "Yves, your gallery is ready." Unset: "Your photos." */
  first?: string | null;
}) {
  const { finals } = initial;
  const [email, setEmail] = React.useState<string | null>(null);
  const [opened, setOpened] = React.useState(false);
  const wall = React.useSyncExternalStore(noSubscribe, wallOn, () => false);
  const phone = React.useSyncExternalStore(noSubscribe, readPhone, () => false);
  const grid = React.useRef<HTMLDivElement>(null);
  // The models view is one column on a phone: the gate wall stands on the photo grid's columns instead, as the proof gate does (Julian: "too zoomed in").
  const wallGrid = React.useRef<HTMLDivElement>(null);
  const tune = useGridwall();
  // Models in key order, photos inside each in shot order. Empty for a delivery with no models: it looks as before.
  const models = React.useMemo(() => {
    const by = new Map<string, Final[]>();
    for (const f of finals) if (f.model) by.set(f.model, [...(by.get(f.model) ?? []), f]);
    // Set order: Lightroom lists a set's collections by name, so "2" before "10".
    return [...by].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  }, [finals]);
  const [view, setView] = React.useState<string>(models.length ? "models" : "all");
  const shown = view === "all" || view === "models" ? finals : finals.filter((f) => f.model === view);
  const one = models.find(([k]) => k === view);
  const [open, setOpen] = React.useState<number | null>(null);
  const swipe = React.useRef<number | null>(null);
  const swiping = useProofSwipe();
  const nine = useGalleryNine(); // the two save buttons say what each is for
  const room = React.useRef<HTMLDivElement>(null);
  const api = React.useRef<SwipeApi>(null);
  // `v` changes when Lightroom republishes an edit, so a cached old copy is never shown.
  const src = React.useCallback((f: { id: string; v: number }) => `/delivery/${id}/f/${f.id}?v=${f.v}`, [id]);
  const total = finals.reduce((n, f) => n + f.bytes, 0);
  const sizeOf = (fs: Final[]) => size(fs.reduce((n, f) => n + f.bytes, 0));
  const closes = initial.closesAt
    ? new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: TZ }).format(new Date(initial.closesAt))
    : null;
  // The last days say so on the page. Read after mount: server and phone can disagree near midnight.
  const clock = useClock();
  const soon = clock ? closingSoon(initial.closesAt, clock) : null;
  // The wall's photos: the top picks, else every final. One array, so the wall is not rebuilt under its own landing.
  const wallFrames = React.useMemo(() => {
    const top = finals.filter((f) => f.top);
    return (top.length ? top : finals).map((f) => ({ src: `${src(f)}&w=800`, w: f.w, h: f.h }));
  }, [finals, src]);
  const walling = wall && !opened;

  // What this address already took, kept in this browser: the button reads "Downloaded · Nov 19" after.
  const [done, setDone] = React.useState<Record<string, string>>({});
  // The review line. A save from a model card sits below it, so it waits for the next view: Safari would push the grid down mid-tap.
  const [ask, setAsk] = React.useState(false);
  const keyOf = (address: string) => `dlv-done:${id}:${address.toLowerCase()}`;
  const doneKey = email ? keyOf(email) : null;

  const track = React.useCallback(
    (b: Record<string, unknown>) =>
      fetch(`/api/proof/${id}/track`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(b),
        keepalive: true,
      }).catch(() => {}),
    [id],
  );
  /** Logged first, then the browser takes the file: a plain link, so phones save it their own way. */
  const zipHref = (k: string) => `/delivery/${id}/zip?m=${encodeURIComponent(k)}`;
  /** Kept in this browser per address: "Downloaded · Nov 19" on a zip, "Saved · Nov 19" on Save to Photos (`p:<key>`). */
  const mark = (key: string) => {
    if (view !== "models" || key === "all" || key === "p:all") setAsk(true);
    setDone((d) => {
      const next = { ...d, [key]: new Date().toISOString() };
      if (doneKey) localSet(doneKey, JSON.stringify(next));
      return next;
    });
  };
  const took = (what: string) => {
    if (email) track({ email, kind: "download", id: what });
    if (what === "all" || models.some(([k]) => k === what)) mark(what);
  };
  const download = (what: string, href: string) => {
    took(what);
    window.location.assign(href);
  };
  /* On a phone the 2000px copies go to the share sheet, where "Save Images" puts them in Photos; a zip only reaches Files.
     BATCH photos per sheet, each batch its own tap (Safari shares only from a tap), so a big set never sits in memory at once.
     `busy` while a batch loads; `files` a loaded batch Safari refused or the client closed, kept for a fresh tap; `from` the next batch. */
  const [share, setShare] = React.useState<{ k: string; from: number; busy?: boolean; files?: File[] } | null>(null);
  // The zip a phone just took, this visit only: the Files steps show under its button.
  const [zipped, setZipped] = React.useState<string | null>(null);
  const zip = (what: string, href: string) => {
    if (phone) setZipped(what);
    download(what, href);
  };
  // Select on a phone: tap photos to pick them, then Save N to Photos.
  const [picking, setPicking] = React.useState(false);
  const [picked, setPicked] = React.useState<string[]>([]);
  const stopPicking = () => {
    setPicking(false);
    setPicked([]);
    if (share?.k === "sel") setShare(null);
  };
  // New picks void a batch already loaded for the old ones.
  const pick = (next: (p: string[]) => string[]) => {
    if (share?.k === "sel" && !share.busy) setShare(null);
    setPicked(next);
  };
  /** `k` keys the button's state; `beacon` is what the desk logs (a final id, "all" or a model); `fallback` downloads instead when sharing fails. */
  const toPhotos = async (
    k: string,
    fs: Final[],
    { url = src, fallback, beacon = k }: { url?: (f: Final) => string; fallback?: string; beacon?: string } = {},
  ) => {
    if (share?.busy) return; // a batch is on its way: a second tap must not start another, or the zip
    const from = share?.k === k ? share.from : 0;
    let files = share?.k === k ? share.files : undefined;
    try {
      if (!files) {
        setShare({ k, from, busy: true });
        files = await Promise.all(
          fs.slice(from, from + BATCH).map(async (f) => {
            // once more for a copy that was still being made (503)
            const r = await fetch(url(f)).then((x) => (x.ok ? x : fetch(url(f))));
            if (!r.ok) throw new Error(String(r.status));
            return new File([await r.blob()], f.file, { type: "image/jpeg" });
          }),
        );
      }
      await navigator.share({ files });
      if (from === 0) took(beacon);
      if (from + BATCH < fs.length) return setShare({ k, from: from + BATCH });
      setShare(null);
      if (k === "sel") stopPicking();
      else if (fs.length > 1) mark(`p:${k}`);
    } catch (e) {
      // Safari wants a fresh tap when the photos took too long to arrive, and a closed sheet may be reopened: keep them ready.
      if (files && ["NotAllowedError", "AbortError"].includes((e as Error).name)) return setShare({ k, from, files });
      setShare(null);
      if (fallback) download(beacon, fallback);
    }
  };
  const photosLabel = (k: string, n: number, idle = "Save to Photos") => {
    const s = share?.k === k ? share : null;
    const range = (from: number) => (n > BATCH ? `Save ${from + 1}–${Math.min(from + BATCH, n)} of ${n}` : null);
    if (s?.busy) return n === 1 ? "Photo downloading…" : "Photos downloading…";
    if (s?.files) return "Tap to save";
    if (s) return range(s.from) ?? idle;
    return done[`p:${k}`] ? `Saved · ${day(done[`p:${k}`])}` : (range(0) ?? idle);
  };
  const zipLabel = (what: string, label: string) => (done[what] ? `Downloaded · ${day(done[what])}` : label);
  // The address is kept per gallery, so a client coming back is not asked again.
  const emailKey = `dlv-email:${id}`;
  /** `fresh` is a real gate submit: only that is logged as an open, and only that keeps the address. */
  const enter = (address: string, name?: string, fresh = true) => {
    setEmail(address);
    // a kept value that is not JSON leaves the list empty
    try {
      const kept = JSON.parse(localGet(keyOf(address)) ?? "{}");
      setDone(kept);
      setAsk(Object.keys(kept).length > 0);
    } catch {}
    if (!fresh) return;
    localSet(emailKey, address);
    track({ email: address, kind: "open", ...(name ? { name } : {}) });
  };

  /* Back steps inside the gallery: opening a model or a photo pushes an entry
     (`?m=<model>&p=<photo id>`, so a reload lands there too); arrow steps replace it.
     `back` marks an entry this page pushed, so closing it is a real history.back(). */
  const defaultView = models.length ? "models" : "all";
  const listOf = (v: string) => (v === "all" || v === "models" ? finals : finals.filter((f) => f.model === v));
  const nav = (v: string, o: number | null, push: boolean) => {
    const u = new URL(location.href);
    u.searchParams.delete("m");
    u.searchParams.delete("p");
    if (v !== "all" && v !== "models") u.searchParams.set("m", v);
    const f = o === null ? null : listOf(v)[o];
    if (f) u.searchParams.set("p", f.id);
    const back = push || Boolean((history.state as { dlv?: { back?: boolean } } | null)?.dlv?.back);
    // Only our own key: Next copies its router state in and syncs its URL (a spread `__NA` would skip that).
    history[push ? "pushState" : "replaceState"]({ dlv: { v, o, back } }, "", u.pathname + u.search + u.hash);
    setView(v);
    setOpen(o);
  };
  const pushed = () => Boolean((history.state as { dlv?: { back?: boolean } } | null)?.dlv?.back);
  const closePhoto = () => {
    if (pushed() && (history.state as { dlv?: { o?: number | null } }).dlv?.o != null) history.back();
    else nav(view, null, false);
  };

  // On load: a kept address skips the gate (no "open" logged), and `?m=`/`?p=` reopen the model and photo.
  React.useEffect(() => {
    const kept = localGet(emailKey);
    if (kept && isEmail(kept)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after hydration, storage is client-only
      enter(kept, undefined, false);
      setOpened(true);
    } else delete document.documentElement.dataset.dlvKept; // a kept value that is no address: show the gate after all
    const q = new URLSearchParams(location.search);
    const m = q.get("m");
    const v = m && models.some(([k]) => k === m) ? m : null;
    const i = q.get("p") ? listOf(v ?? defaultView).findIndex((f) => f.id === q.get("p")) : -1;
    if (v || i >= 0) {
      setView(v ?? defaultView);
      setOpen(i >= 0 ? i : null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);
  React.useEffect(() => {
    const pop = (e: PopStateEvent) => {
      const s = (e.state as { dlv?: { v: string; o: number | null } } | null)?.dlv;
      const v = s?.v ?? defaultView;
      if (v !== view) scrollTo({ top: 0 });
      setView(v);
      setOpen(s?.o ?? null);
    };
    addEventListener("popstate", pop);
    return () => removeEventListener("popstate", pop);
  }, [view, defaultView]);

  const step = (i: number, d: number) => (i + d + shown.length) % shown.length;
  /** One photo on the swipe's strip: the grid's 800px copy shows under the 2000px one until it arrives. */
  const photo = (i: number): Slide => {
    const f = shown[i];
    return {
      key: f.id,
      node: (
        // eslint-disable-next-line @next/next/no-img-element -- private final, 2000px copy
        <img
          src={src(f)}
          alt={`Photo ${i + 1}`}
          width={f.w}
          height={f.h}
          draggable={false}
          style={{ background: `url("${src(f)}&w=800") center / contain no-repeat` }}
        />
      ),
    };
  };
  const show = (i: number) => nav(view, i, false);
  React.useEffect(() => {
    if (open === null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePhoto();
      if (e.key === "ArrowRight") show(step(open, 1));
      if (e.key === "ArrowLeft") show(step(open, -1));
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });
  // The photos either side load while this one is looked at, so an arrow or a swipe lands on a sharp frame.
  const nextSrc = open !== null && shown.length > 1 ? src(shown[(open + 1) % shown.length]) : null;
  const prevSrc = open !== null && shown.length > 2 ? src(shown[(open - 1 + shown.length) % shown.length]) : null;
  React.useEffect(() => {
    for (const s of [nextSrc, prevSrc]) if (s) new Image().src = s;
  }, [nextSrc, prevSrc]);
  /** A model pushes an entry; back to the list pops it when this page pushed it, else replaces. */
  const go = (v: string) => {
    if (Object.keys(done).length) setAsk(true);
    stopPicking();
    if (v === "models" && pushed()) history.back();
    else nav(v, null, v !== "all" && v !== "models");
    scrollTo({ top: 0 });
  };

  // `?proofwall=0`: the split gate, as before.
  if (!email && !wall) {
    return (
      <div className="proof" data-dlv="">
        <SplitGate
          cover={src(finals.find((f) => f.id === initial.cover) ?? finals[0])}
          subhead={initial.subhead}
          sub={`Your photos at full resolution.${closes ? ` Save them by ${closes}.` : ""}`}
          onEnter={(address) => enter(address)}
        />
      </div>
    );
  }

  return (
    <div
      className="proof"
      data-dlv=""
      data-in={email ? "" : undefined}
      data-wall={wall ? (walling ? (email ? "settle" : "gate") : "on") : undefined}
    >
      <div inert={walling || open !== null || undefined}>
        <ProofCursor />
        <header className="proof-top dlv-top">
          {picking ? (
            <button type="button" className="dlv-sel" onClick={stopPicking}>
              Cancel
            </button>
          ) : (
            <Link className="proof-word" href="/">
              Julian Gigola
            </Link>
          )}
          <span />
          {/* The tabs top right (Julian's mock comments); the count lives in the intro line only. */}
          {picking ? (
            <p className="proof-meta dlv-count" aria-live="polite">
              {picked.length ? (
                <>
                  <b>{picked.length}</b> of {shown.length} picked
                </>
              ) : (
                "Tap photos to pick"
              )}
            </p>
          ) : phone && !models.length ? (
            <button type="button" className="dlv-sel" onClick={() => setPicking(true)}>
              Select
            </button>
          ) : models.length ? (
            <nav className="proof-tabs" aria-label="Photos">
              <button type="button" data-on={view !== "all" || undefined} onClick={() => go("models")}>
                BY MODEL
              </button>
              <button type="button" data-on={view === "all" || undefined} onClick={() => go("all")}>
                ALL PHOTOS
              </button>
            </nav>
          ) : (
            <p className="proof-meta">
              <b>{finals.length}</b> photos
            </p>
          )}
        </header>

        {one ? (
          <div className="proof-intro dlv-intro dlv-mh">
            <button type="button" className="dlv-back" onClick={() => go("models")}>
              &larr; All models
            </button>
            <p className="proof-lab">
              Model · {one[1].length} photos · {sizeOf(one[1])}
            </p>
            {/* A numbered model reads SUBJECT02 in the tiles' heavy face; a named model keeps its name. */}
            <h1>{/^\d+$/.test(modelLabel(one[0])) ? `SUBJECT${modelLabel(one[0])}` : modelLabel(one[0])}</h1>
            {/* A phone: the two side by side, equal halves, the zip's size in the line under (Julian picked B, 2026-11-30) */}
            {phone ? (
              <>
                <PhotosPair
                  label={photosLabel(one[0], one[1].length)}
                  done={!!done[`p:${one[0]}`] && share?.k !== one[0]}
                  onSave={() => toPhotos(one[0], one[1], { fallback: zipHref(one[0]) })}
                  onZip={() => zip(one[0], zipHref(one[0]))}
                />
                <p className="proof-mu">{zipped === one[0] ? FILES_HINT : `Zip is ${sizeOf(one[1])}. ${BIG_HINT}`}</p>
              </>
            ) : (
              <button
                type="button"
                className="proof-btn"
                data-done={done[one[0]] ? "" : undefined}
                onClick={() => zip(one[0], zipHref(one[0]))}
              >
                {done[one[0]] ? null : <Icon name="download" />}
                {zipLabel(one[0], `Download zip · ${sizeOf(one[1])}`)}
              </button>
            )}
          </div>
        ) : (
          <div className="proof-intro dlv-intro">
            <p className="proof-lab">
              Finals · {models.length ? `${models.length} models · ` : ""}
              {finals.length} photos · {size(total)}
              {soon !== null && closes ? ` · ${soon} ${soon === 1 ? "day" : "days"} left` : ""}
            </p>
            <h1>{first ? `${first}, your gallery is ready.` : "Your photos."}</h1>
            {initial.subhead ? <p className="proof-sub">{initial.subhead}</p> : null}
            <p className="proof-mu" style={{ marginTop: 18 }}>
              {phone && !models.length
                ? "Full-size JPEGs. Save them all to your camera roll, or tap Select to pick some. Take the full-size zip on a computer."
                : models.length && phone
                  ? "Grouped by model. Save a model's photos to your camera roll here, and take the full-size files on a computer."
                  : models.length
                    ? "Full-size JPEGs, grouped by model. Open a model to see its photos, take one model as a zip, or take everything at once."
                    : "Full-size JPEGs. Save the ones you want, or all of them at once."}
            </p>
            <div className="dlv-dl">
              {phone && !models.length ? (
                <>
                  <PhotosPair
                    label={photosLabel("all", finals.length)}
                    done={!!done["p:all"] && share?.k !== "all"}
                    onSave={() => toPhotos("all", finals, { fallback: `/delivery/${id}/zip` })}
                    onZip={() => zip("all", `/delivery/${id}/zip`)}
                  />
                  <p className="proof-mu">
                    {zipped === "all"
                      ? FILES_HINT
                      : `Photos go in at phone size. The zip is ${size(total)}, full size, best on a computer.`}
                  </p>
                </>
              ) : (
                <button
                  type="button"
                  className="proof-btn"
                  data-done={done.all ? "" : undefined}
                  onClick={() => zip("all", `/delivery/${id}/zip`)}
                >
                  {done.all ? null : <Icon name="download" />}
                  {zipLabel("all", `Download all · ${size(total)}`)}
                </button>
              )}
              {phone && models.length ? <p className="proof-mu">{zipped === "all" ? FILES_HINT : BIG_HINT}</p> : null}
              {closes ? (
                <p className="proof-mu">
                  <b>Closes {closes}</b>. Keep a copy.
                </p>
              ) : null}
              {/* Once they have their photos, the same words for every client (Google's rule). A new tab, so the gallery stays open. */}
              {ask ? (
                <p className="proof-mu dlv-ask">
                  A line or two on Google about our shoot helps new clients find me.{" "}
                  <a href={GOOGLE_REVIEW} target="_blank" rel="noopener">
                    Leave a review
                  </a>
                </p>
              ) : null}
            </div>
          </div>
        )}

        {view === "models" ? (
          <div className="proof-grid" ref={wallGrid} aria-hidden style={{ height: 0, paddingBottom: 0, visibility: "hidden" }} />
        ) : null}
        {view === "models" ? (
          <div className="proof-grid dlv-models" ref={grid}>
            {models.map(([k, fs], i) => {
              // One top pick (five stars, else the first) with the next three under it, styling and angles.
              const top = fs.find((f) => f.top) ?? fs[0];
              const under = fs.filter((f) => f !== top).slice(0, 3);
              return (
                <div key={k} className="dlv-card">
                  <div className="dlv-cover">
                    {/* The 2000px copy only where 800 is soft: a full-width phone card at 2-3x. Desktop cards stay 800. */}
                    {/* eslint-disable-next-line @next/next/no-img-element -- private final, 800px or 2000px copy */}
                    <img
                      src={`${src(top)}&w=800`}
                      srcSet={`${src(top)}&w=800 800w, ${src(top)} 2000w`}
                      sizes="(max-width: 700px) 100vw, 400px"
                      alt=""
                      loading={i < 6 ? "eager" : "lazy"}
                      draggable={false}
                    />
                    <span className="dlv-num" aria-hidden="true">
                      {modelLabel(k)}
                    </span>
                    <button type="button" className="proof-open" aria-label={`Open model ${modelLabel(k)}`} onClick={() => go(k)} />
                  </div>
                  {under.length ? (
                    <button type="button" className="dlv-minis" tabIndex={-1} aria-hidden="true" onClick={() => go(k)}>
                      {under.map((f) => (
                        <span key={f.id} className="dlv-mini">
                          {/* eslint-disable-next-line @next/next/no-img-element -- private final, 800px copy */}
                          <img src={`${src(f)}&w=800`} alt="" loading={i < 6 ? "eager" : "lazy"} draggable={false} />
                          <i className="dlv-mn">{ordinal(fs.indexOf(f))}</i>
                        </span>
                      ))}
                    </button>
                  ) : null}
                  <div className="dlv-cap">
                    <span>{fs.length} photos</span>
                    <button
                      type="button"
                      className="dlv-zip"
                      data-done={done[k] && share?.k !== k ? "" : undefined}
                      onClick={() => (phone ? toPhotos(k, fs, { fallback: zipHref(k) }) : download(k, zipHref(k)))}
                    >
                      {phone && (!done[k] || share?.k === k) ? (
                        photosLabel(k, fs.length)
                      ) : done[k] ? (
                        zipLabel(k, "")
                      ) : (
                        <>
                          Download zip<span className="dlv-sz"> · {sizeOf(fs)}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <>
            {/* A delivery with models keeps its tabs in the header, so Select sits over the grid. */}
            {phone && models.length && !picking ? (
              <div className="dlv-selrow">
                <button type="button" className="dlv-sel" onClick={() => setPicking(true)}>
                  Select
                </button>
              </div>
            ) : null}
            <div className="proof-grid dlv-grid" ref={grid} data-picking={picking || undefined}>
              {shown.map((f, i) => (
                <div key={f.id} className="proof-cell" data-on={(picking && picked.includes(f.id)) || undefined}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- private finals from the Worker, not the image CDN */}
                  <img
                    src={`${src(f)}&w=800`}
                    alt=""
                    loading={i < 8 ? "eager" : "lazy"}
                    width={f.w || undefined}
                    height={f.h || undefined}
                    draggable={false}
                  />
                  {picking ? (
                    <button
                      type="button"
                      className="proof-open"
                      aria-label={`Pick photo ${i + 1}`}
                      aria-pressed={picked.includes(f.id)}
                      onClick={() => pick((p) => (p.includes(f.id) ? p.filter((x) => x !== f.id) : [...p, f.id]))}
                    />
                  ) : (
                    <button type="button" className="proof-open" aria-label={`Open photo ${i + 1}`} onClick={() => nav(view, i, true)} />
                  )}
                  <span className="proof-no">
                    {ordinal(i)}
                    {initial.labels ? ` · ${f.file}` : ""}
                  </span>
                  {picking ? (
                    <span className="proof-mark" aria-hidden="true">
                      <i>{picked.includes(f.id) ? picked.indexOf(f.id) + 1 : ""}</i>
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
            {picking ? (
              <div className="dlv-bar">
                <PhotosPair
                  label={photosLabel("sel", picked.length, picked.length ? `Save ${picked.length} to Photos` : "Save to Photos")}
                  disabled={!picked.length}
                  alt={picked.length === shown.length ? "None" : "All"}
                  onSave={() =>
                    toPhotos(
                      "sel",
                      shown.filter((f) => picked.includes(f.id)),
                      // the desk logs one download: everything as "all", else the first photo picked
                      { beacon: picked.length === finals.length ? "all" : picked[0] },
                    )
                  }
                  onZip={() => pick(() => (picked.length === shown.length ? [] : shown.map((f) => f.id)))}
                />
              </div>
            ) : null}
          </>
        )}
        {comp && !one ? (
          <>
            <CompReady id={id} comp={comp} finals={finals} />
            <CompCards id={id} comp={comp} finals={finals} />
          </>
        ) : null}
      </div>

      {walling ? (
        <ProofWall
          frames={wallFrames}
          sub={initial.subhead}
          grid={view === "models" ? wallGrid : grid}
          tune={tune}
          isEmail={isEmail}
          words={{
            title: "Your photos are ready.",
            name: "Name",
            email: "Email",
            note: "View and download your photos at full resolution.",
            cta: "Open",
            foot: `Finals · ${models.length ? `${models.length} models · ` : ""}${finals.length} photos`,
          }}
          onAccept={(name, address) => enter(address, name)}
          onDone={() => setOpened(true)}
        />
      ) : null}

      {!walling && open !== null && shown[open] ? (
        <div className="proof-lb" ref={room} role="dialog" aria-modal="true" aria-label={`Photo ${open + 1}`}>
          <div className="proof-lt">
            <span>
              {one ? `${modelLabel(one[0])} · ` : ""}
              {ordinal(open)} / {shown.length}
            </span>
            <button type="button" className="proof-close" onClick={() => (swiping ? api.current?.close() : closePhoto())}>
              Close
            </button>
          </div>
          {swiping ? (
            <FrameSwipe
              prev={open > 0 ? photo(open - 1) : null}
              cur={photo(open)}
              next={open < shown.length - 1 ? photo(open + 1) : null}
              onStep={(d) => show(step(open, d))}
              onClose={closePhoto}
              room={room}
              api={api}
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
                if (Math.abs(dx) > 50) show(step(open, dx < 0 ? 1 : -1));
                swipe.current = null;
              }}
            >
              <button type="button" className="proof-arr l" aria-label="Previous" onClick={() => show(step(open, -1))}>
                &larr;
              </button>
              {/* The grid's 800px copy, already in the cache, shows under the 2000px one until it arrives. */}
              {/* eslint-disable-next-line @next/next/no-img-element -- private final, 2000px copy */}
              <img
                key={shown[open].id}
                src={src(shown[open])}
                alt={`Photo ${open + 1}`}
                width={shown[open].w}
                height={shown[open].h}
                style={{ background: `url("${src(shown[open])}&w=800") center / contain no-repeat` }}
              />
              <button type="button" className="proof-arr r" aria-label="Next" onClick={() => show(step(open, 1))}>
                &rarr;
              </button>
            </div>
          )}
          <div className="proof-lf">
            <span>
              {shown[open].file} · {nine ? "2000px or " : ""}
              {size(shown[open].bytes)}
            </span>
            <div className="proof-acts">
              {/* The 2000px copy, for posting and texting. */}
              <button
                type="button"
                className="proof-btn ghost"
                aria-label={nine ? "Save for Instagram, 2000 pixels" : undefined}
                onClick={() => download(shown[open].id, `/delivery/${id}/web/${shown[open].id}`)}
              >
                {nine ? "For Instagram" : "Save for web"}
              </button>
              {/* An iPhone's download lands in Files: there the original goes through the share sheet into Photos. */}
              {phone ? (
                <button
                  type="button"
                  className="proof-btn"
                  aria-label={nine && share?.k !== shown[open].id ? "Save full size to Photos" : undefined}
                  onClick={() => {
                    const f = shown[open];
                    const dl = (x: { id: string }) => `/delivery/${id}/dl/${x.id}`;
                    toPhotos(f.id, [f], { url: dl, fallback: dl(f) });
                  }}
                >
                  {photosLabel(shown[open].id, 1, nine ? "Full size" : undefined)}
                </button>
              ) : (
                <button
                  type="button"
                  className="proof-btn"
                  aria-label={nine ? "Save full size" : undefined}
                  onClick={() => download(shown[open].id, `/delivery/${id}/dl/${shown[open].id}`)}
                >
                  {nine ? "Full size" : "Save"}
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
