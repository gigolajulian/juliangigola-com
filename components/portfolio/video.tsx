"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { IndexRow } from "@/components/site/index-row";
import { DsEye, DsMeta } from "@/components/site/ds-head";
import { dsOn, useDs } from "@/lib/flags/ds";
import { PageFoot } from "@/components/site/foot";
import { Mark } from "@/components/site/duo";
import {
  REEL,
  creditOf,
  embedUrl,
  previewUrl,
  captionsOff,
  captionsOn,
  vimeoCaptionsOff,
  vimeoListen,
  vimeoPlays,
  posterFor,
  sectionName,
  type Video,
} from "@/lib/work/videos";
import { noSubscribe, pad } from "@/lib/utils";
import { Icon } from "@/components/site/icon";
import { FilmRoom } from "@/components/portfolio/film-room";
import { filmRoomOn, useFilmRoom } from "@/lib/flags/filmroom";

/* JG V3 Motion (Julian): A as an index over one full-screen stage;
   scrolling swaps the film and its title, bottom left. Phones get the same
   stage, on stills. Every film plays muted once it is
   in frame; a click opens the player, and Back, Esc, the browser's back or
   a click outside the film puts the visitor where they were. */

const reel: Video = {
  id: "reel",
  title: REEL.title,
  provider: REEL.provider,
  videoId: REEL.videoId,
  section: "music",
  poster: REEL.poster,
  previewAt: 0,
};
/* Julian's order: the reel, Clean, Ladera Granola, The Description, then
   the rest varied between the two sections. */
const ORDER = [
  "youtube-lmR6-qjutn0",
  "vimeo-895734192",
  "youtube-E7N7HDnQjfI",
  "youtube-9QGO20Jgz7s",
  "youtube-ym7xEK50OT0",
  "youtube-pwzi7LKu-_I",
  "youtube-bqw03DYQavM",
  "youtube-1e1fYalqTJs",
];
const rank = (v: Video) => ORDER.indexOf(v.id) + 1 || 99;
/* A client's logo slug; Sammy Shiblaq releases under Empire, Imanemun's
   Dide O Del under Paydar (Julian). */
const markOf = (client: string) =>
  client === "Sammy Shiblaq" ? "empire" : client === "Imanemun" ? "paydar" : client.toLowerCase().replace(/\s+/g, "-");
/** A film's anchor on this page, its client's slug: client logos and the home's film list link to it. */
const anchorOf = (v: Video) => (v.client ? markOf(v.client) : "");
const subOf = (v: Video) => (v.id === "reel" ? "Reel" : [creditOf(v), v.year ?? sectionName(v.section)].filter(Boolean).join(" · "));
/* What the film is, in one line: "Music video · Artist" or "Brand film · Client". The reel is the reel. */
const tagOf = (v: Video) =>
  v.id === "reel" ? "Reel" : [v.section === "music" ? "Music video" : "Brand film", creditOf(v)].filter(Boolean).join(" · ");
const still = () => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/* A muted preview. YouTube draws its own controls while a film loads, is
   paused or has just started (on phones even with controls=0), so the
   poster stays on top until the player says it has been playing a moment.
   A phone that blocks autoplay keeps the still. Vimeo's background mode
   has no controls; it shows after the same short wait. */
function Loop({ v }: { v: Video }) {
  const ref = React.useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = React.useState(false);
  const yt = v.provider === "youtube";
  React.useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const onMsg = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow) return;
      let m;
      try {
        m = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
      } catch {
        return;
      }
      if (m?.event === "ready") return void vimeoListen(ref.current?.contentWindow);
      if (vimeoPlays(m)) return setReady(true);
      const state = m?.event === "onStateChange" ? m.info : m?.event === "infoDelivery" ? m.info?.playerState : undefined;
      if (typeof state !== "number") return;
      clearTimeout(t);
      if (state === 1) {
        captionsOff(ref.current?.contentWindow);
        t = setTimeout(() => setReady(true), 2500);
      } else setReady(false);
    };
    addEventListener("message", onMsg);
    return () => {
      clearTimeout(t);
      removeEventListener("message", onMsg);
    };
  }, []);
  const hello = () => {
    if (yt) ref.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1 }), "*");
    else vimeoListen(ref.current?.contentWindow);
  };
  return (
    <iframe
      ref={ref}
      onLoad={hello}
      className="mo-loop"
      data-ready={ready || undefined}
      src={previewUrl(v) + (yt ? "&enablejsapi=1" : "")}
      title=""
      aria-hidden
      tabIndex={-1}
      /* fullscreen too: YouTube's player checks it on start, and WebKit throws when it's not allowed */
      allow="autoplay; fullscreen"
    />
  );
}

/* The player: the film over the whole screen, in a modal dialog with a
   history entry so the phone's back gesture closes it instead of leaving
   the page. YouTube's and Vimeo's own controls are off; ours drive both
   players over postMessage. A clear layer over the film takes every move
   and click (an iframe would swallow them): a move brings the bars back,
   a click plays or pauses. Paused, the film dims and the bars stay up. */
const clock = (s: number) => `${pad(Math.floor(s / 60))}:${pad(Math.floor(s % 60))}`;
const playerSrc = (v: Video) =>
  embedUrl(v) + (v.provider === "youtube" ? "&controls=0&enablejsapi=1&iv_load_policy=3&cc_load_policy=0" : "&controls=0&api=1");

function Player({ v, list, onGo, onClose }: { v: Video | null; list: Video[]; onGo: (v: Video) => void; onClose: () => void }) {
  const n = v ? list.findIndex((x) => x.id === v.id) : 0;
  const prev = list[n - 1];
  const next = list[n + 1];
  const k = dsOn() ? 1 : 0; // ds: films count from 01 (R3); read on open, the player is empty until a click
  const ref = React.useRef<HTMLDialogElement>(null);
  const frame = React.useRef<HTMLIFrameElement>(null);
  const [shown, setShown] = React.useState(true);
  const [paused, setPaused] = React.useState(false);
  const [muted, setMuted] = React.useState(false);
  // Captions start off; the CC button turns them on and the choice holds for the visit.
  const [cc, setCc] = React.useState(false);
  const ccRef = React.useRef(false);
  const [time, setTime] = React.useState({ at: 0, dur: 0 });
  const t = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const poke = React.useCallback(() => {
    setShown(true);
    clearTimeout(t.current);
    t.current = setTimeout(() => setShown(false), 2500);
  }, []);
  React.useEffect(() => {
    const d = ref.current;
    if (!v || !d) return;
    setPaused(false);
    setMuted(false);
    setTime({ at: 0, dur: 0 });
    d.showModal();
    d.focus(); // not the iframe, which would swallow the keys
    poke();
    // One history entry for the player, however many films are stepped through in it.
    if (history.state?.player) history.replaceState({ player: v.id }, "");
    else history.pushState({ player: v.id }, "");
    addEventListener("popstate", onClose);
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      let m;
      try {
        m = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
      } catch {
        return;
      }
      if (m?.event === "infoDelivery" && m.info) {
        const i = m.info;
        if (typeof i.playerState === "number") setPaused(i.playerState === 2);
        if (typeof i.muted === "boolean") setMuted(i.muted);
        if (typeof i.currentTime === "number") setTime((p) => ({ at: i.currentTime, dur: i.duration ?? p.dur }));
      } else if (m?.event === "onStateChange") setPaused(m.info === 2);
      else if (m?.event === "pause" || m?.event === "play") setPaused(m.event === "pause");
      else if ((m?.event === "timeupdate" || m?.event === "playProgress") && m.data) setTime({ at: m.data.seconds, dur: m.data.duration });
      else if (m?.event === "ready" || m?.event === "onReady" || m?.event === "initialDelivery" || m?.event === "onApiChange") hello();
    };
    addEventListener("message", onMsg);
    return () => {
      clearTimeout(t.current);
      removeEventListener("popstate", onClose);
      removeEventListener("message", onMsg);
      if (d.open) d.close();
    };
  }, [v, onClose, poke]);

  const post = (yt: string, args: unknown[], vimeo: string, value?: unknown) => {
    const w = frame.current?.contentWindow;
    if (!w || !v) return;
    w.postMessage(JSON.stringify(v.provider === "youtube" ? { event: "command", func: yt, args } : { method: vimeo, value }), "*");
  };
  function hello() {
    const w = frame.current?.contentWindow;
    if (!w || !v) return;
    if (v.provider === "youtube") {
      w.postMessage(JSON.stringify({ event: "listening", id: 1 }), "*");
      // Captions off by default, whatever the viewer's YouTube setting, unless the CC button turned them on.
      if (ccRef.current) captionsOn(w, "youtube");
      else captionsOff(w);
    } else {
      for (const value of ["pause", "play", "timeupdate", "playProgress"])
        w.postMessage(JSON.stringify({ method: "addEventListener", value }), "*");
      if (ccRef.current) captionsOn(w, "vimeo");
    }
  }
  const captions = () => {
    const on = !ccRef.current;
    ccRef.current = on;
    setCc(on);
    const w = frame.current?.contentWindow;
    if (w && v) {
      if (on) captionsOn(w, v.provider);
      else if (v.provider === "youtube") captionsOff(w);
      else vimeoCaptionsOff(w);
    }
    poke();
  };
  const toggle = () => {
    post(paused ? "playVideo" : "pauseVideo", [], paused ? "play" : "pause");
    setPaused(!paused);
    poke();
  };
  const seek = (s: number) => {
    const at = Math.max(0, Math.min(time.dur, s));
    post("seekTo", [at, true], "setCurrentTime", at);
    setTime((p) => ({ ...p, at }));
    poke();
  };
  const sound = () => {
    post(muted ? "unMute" : "mute", [], "setMuted", !muted);
    setMuted(!muted);
    poke();
  };
  const full = () => (document.fullscreenElement ? document.exitFullscreen() : ref.current?.requestFullscreen());
  const back = () => history.back();
  const keys = (e: React.KeyboardEvent) => {
    poke();
    if ((e.target as HTMLElement).closest("button, input") || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === " " || e.key === "k") {
      e.preventDefault();
      toggle();
    } else if (e.key === "ArrowRight") seek(time.at + 5);
    else if (e.key === "ArrowLeft") seek(time.at - 5);
    else if (e.key === "m") sound();
    else if (e.key === "c") captions();
    else if (e.key === "f") full();
  };
  const up = shown || paused;
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className="v3 mo-player"
      aria-label={v?.title}
      data-shown={up || undefined}
      data-paused={paused || undefined}
      onPointerMove={poke}
      onKeyDown={keys}
      onCancel={(e) => {
        e.preventDefault();
        if (document.fullscreenElement) document.exitFullscreen();
        else back();
      }}
    >
      {v ? (
        <>
          <iframe
            ref={frame}
            onLoad={hello}
            src={playerSrc(v)}
            title={v.title}
            tabIndex={-1}
            allow="autoplay; fullscreen; picture-in-picture"
          />
          <div className="pl-tint" />
          <div className="pl-wake" onClick={toggle} />
          {/* Paused (Julian): the outer thirds step to the film before and after. */}
          {paused && prev ? (
            <button type="button" className="pl-step prev" onClick={() => onGo(prev)}>
              <span className="lbl">
                <Icon name="left" /> {pad(n - 1 + k)}
              </span>
              <b>{prev.title}</b>
            </button>
          ) : null}
          {paused && next ? (
            <button type="button" className="pl-step next" onClick={() => onGo(next)}>
              <span className="lbl">
                {pad(n + 1 + k)} <Icon name="right" />
              </span>
              <b>{next.title}</b>
            </button>
          ) : null}
          <div className="pl-bar lbl">
            <button type="button" onClick={back}>
              <Icon name="left" /> Back
            </button>
            <span>
              {pad(n + k)} / {pad(list.length - 1 + k)}
            </span>
          </div>
          <div className="pl-info">
            <div className="pl-meta">
              <div>
                <b>{v.title}</b>
                <span className="lbl">{subOf(v)}</span>
              </div>
              {v.client ? <Mark slug={markOf(v.client)} name={v.client} h={26} even /> : null}
            </div>
            <div className="pl-ctl lbl">
              <button type="button" onClick={toggle}>
                {paused ? "Play" : "Pause"}
              </button>
              <span className="pl-time">
                {clock(time.at)} / {clock(time.dur)}
              </span>
              <input
                type="range"
                min={0}
                max={time.dur || 1}
                step={0.1}
                value={time.at}
                onChange={(e) => seek(Number(e.target.value))}
                aria-label="Seek"
                style={{ "--p": `${time.dur ? (time.at / time.dur) * 100 : 0}%` } as React.CSSProperties}
              />
              <button type="button" onClick={sound}>
                {muted ? "Sound off" : "Sound on"}
              </button>
              <button type="button" onClick={captions} aria-pressed={cc}>
                {cc ? "CC on" : "CC off"}
              </button>
              <button type="button" onClick={full}>
                Full
              </button>
            </div>
          </div>
        </>
      ) : null}
    </dialog>
  );
}

function Desk({ films, onPlay }: { films: Video[]; onPlay: (v: Video) => void }) {
  const [i, setI] = React.useState(0);
  const moving = React.useSyncExternalStore(
    noSubscribe,
    () => !still() && matchMedia("(min-width: 801px)").matches,
    () => false,
  );
  const steps = React.useRef<(HTMLDivElement | null)[]>([]);
  React.useEffect(() => {
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setI(Number((e.target as HTMLElement).dataset.i))), {
      rootMargin: "-50% 0px -50% 0px",
    });
    steps.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);
  const v = films[i];
  const k = useDs() ? 1 : 0; // ds: films count from 01 (R3)
  return (
    <div className="mo-desk">
      <div className="mo-stage">
        {films.map((f, j) => {
          const poster = posterFor(f);
          return (
            <div key={f.id} className="mo-shot" data-on={j === i || undefined}>
              {poster ? <Image src={poster} alt="" fill priority={j === 0} sizes="100vw" style={{ objectFit: "cover" }} /> : null}
              {moving && j === i ? <Loop v={f} /> : null}
            </div>
          );
        })}
        <button type="button" className="mo-hit" onClick={() => onPlay(v)} aria-label={`Play ${v.title}`} />
        <p className="mo-h lbl" aria-hidden>
          Motion · {pad(films.length)} films
        </p>
        <div className="mo-cap" key={v.id}>
          <span className="lbl">
            {pad(i + k)} · {subOf(v)}
          </span>
          <h2>{v.title}</h2>
        </div>
        <ol className="mo-index lbl">
          {films.map((f, j) => (
            <li key={f.id}>
              <button
                type="button"
                aria-current={j === i || undefined}
                onClick={() => steps.current[j]?.scrollIntoView({ behavior: still() ? "auto" : "smooth" })}
              >
                <span>{pad(j + k)}</span>
                {f.title}
              </button>
            </li>
          ))}
        </ol>
        {/* The client's logo at the top of the film, under the page label (Julian). */}
        {v.client ? (
          <span className="mo-mark" key={`${v.id}-mk`}>
            <Mark slug={markOf(v.client)} name={v.client} h={26} even />
          </span>
        ) : null}
        <div className="mo-play">
          <button type="button" className="btn fill cn-light" onClick={() => onPlay(v)}>
            Play with sound
          </button>
        </div>
      </div>
      <div className="mo-steps" aria-hidden>
        {films.map((f, j) => (
          <div
            key={f.id}
            data-i={j}
            ref={(el) => {
              steps.current[j] = el;
            }}
          />
        ))}
      </div>
    </div>
  );
}

function Row({ v, i, onOpen, bare = false }: { v: Video; i: number; onOpen: (v: Video) => void; bare?: boolean }) {
  const poster = posterFor(v);
  return (
    <button type="button" className="mo-row" onClick={() => onOpen(v)} aria-label={`Open ${v.title}`}>
      <span className="mo-frame">
        {poster ? <Image src={poster} alt="" fill sizes="100vw" priority={i === 0} style={{ objectFit: "cover" }} /> : null}
      </span>
      <IndexRow n={i + 1} title={v.title} right={tagOf(v)} />
      <span className="ds-off">
        <span className="mo-row-cap">
          <span className="lbl mute">{bare ? subOf(v).split(" · ")[0] : subOf(v)}</span>
          <b>{v.title}</b>
        </span>
      </span>
      {v.client ? (
        <span className="mo-row-mk">
          <Mark slug={markOf(v.client)} name={v.client} h={20} even />
        </span>
      ) : null}
    </button>
  );
}

/* The phone's film: the player with the film's still held over it until the player says frames are moving, so its
   loading (a black box, then YouTube's white one) is never on screen. The still takes no taps, and lifts after 3s
   whatever happens: a phone that refuses autoplay then shows the player's own play button. Once up it stays up. */
// Ask to be told: YouTube's states, Vimeo's progress. Nothing else is sent, the player keeps its own settings.
const listen = (w: Window | null | undefined, yt: boolean) =>
  w?.postMessage(JSON.stringify(yt ? { event: "listening", id: 1 } : { method: "addEventListener", value: "playProgress" }), "*");

function Film({ v }: { v: Video }) {
  const ref = React.useRef<HTMLIFrameElement>(null);
  const [up, setUp] = React.useState(false);
  const yt = v.provider === "youtube";
  const poster = posterFor(v);
  // The player's empty page is white until it draws: kept off the black box until the still is over it (iPhone, 43 to 167ms of white).
  const [seen, setSeen] = React.useState(!poster);
  React.useEffect(() => {
    const t = setTimeout(() => setUp(true), 3000);
    const onMsg = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow) return;
      let m;
      try {
        m = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
      } catch {
        return;
      }
      if (m?.event === "ready") return void listen(ref.current?.contentWindow, yt);
      const state = m?.event === "onStateChange" ? m.info : m?.event === "infoDelivery" ? m.info?.playerState : undefined;
      if (state === 1 || vimeoPlays(m)) setUp(true);
    };
    addEventListener("message", onMsg);
    return () => {
      clearTimeout(t);
      removeEventListener("message", onMsg);
    };
  }, [yt]);
  return (
    <div className="mo-film">
      <iframe
        ref={ref}
        onLoad={() => listen(ref.current?.contentWindow, yt)}
        src={embedUrl(v) + (yt ? "&enablejsapi=1" : "")}
        title={v.title}
        allow="autoplay; fullscreen; picture-in-picture"
        allowFullScreen
        style={seen || up ? undefined : { opacity: 0 }}
      />
      {poster ? (
        <Image
          className="mo-still"
          data-up={up || undefined}
          src={poster}
          alt=""
          fill
          sizes="100vw"
          style={{ objectFit: "cover" }}
          onLoad={() => setSeen(true)}
          onError={() => setSeen(true)}
        />
      ) : null}
    </div>
  );
}

/* Phones (Julian): the films stacked, one 16:9 still each, for an easy
   scroll. A tap opens that film's page: it plays at the top, its title,
   credit and logo under it, the next two films side by side. A history entry
   per page, so the back gesture returns to the list. Stills in the list,
   because YouTube keeps its own controls on a phone's muted preview. */
function Stack({ films }: { films: Video[] }) {
  const [open, setOpen] = React.useState<Video | null>(null);
  React.useEffect(() => {
    const onPop = () => setOpen(films.find((f) => f.id === history.state?.film) ?? null);
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, [films]);
  const go = (v: Video) => {
    if (history.state?.film) history.replaceState({ film: v.id }, "");
    else history.pushState({ film: v.id }, "");
    setOpen(v);
    scrollTo(0, 0);
  };
  if (!open)
    return (
      <div className="mo-stack">
        <p className="lbl mute" aria-hidden>
          Motion · {pad(films.length)} films
        </p>
        {films.map((v, i) => (
          <Row key={v.id} v={v} i={i} onOpen={go} />
        ))}
      </div>
    );
  const n = films.findIndex((f) => f.id === open.id);
  return (
    <div className="mo-stack">
      <button type="button" className="mo-back lbl" onClick={() => history.back()}>
        <Icon name="left" /> Motion
      </button>
      <Film key={open.id} v={open} />
      <div className="mo-row mo-now">
        <span className="mo-row-cap">
          <span className="lbl mute">{subOf(open)}</span>
          <b>{open.title}</b>
        </span>
        {open.client ? (
          <span className="mo-row-mk">
            <Mark slug={markOf(open.client)} name={open.client} h={24} even />
          </span>
        ) : null}
      </div>
      <h2 className="lbl mute mo-more">More films</h2>
      <div className="mo-pair">
        {films
          .map((_, k) => films[(n + 1 + k) % films.length])
          .filter((f) => f.id !== open.id && !f.title.startsWith("Iranian Americans")) // Julian: never suggested
          .slice(0, 2)
          .map((f) => (
            <Row key={f.id} v={f} i={films.indexOf(f)} onOpen={go} bare />
          ))}
      </div>
    </div>
  );
}

export function VideoIndex({ videos, onwards }: { videos: Video[]; onwards?: { href: string; name: string } }) {
  const sorted = React.useMemo(() => [...videos].sort((a, b) => rank(a) - rank(b)), [videos]);
  const all = React.useMemo(() => [reel, ...sorted], [sorted]);
  const [playing, setPlaying] = React.useState<Video | null>(null);
  const close = React.useCallback(() => setPlaying(null), []);
  /* A client logo links here as #<client slug>: open on that client's film. */
  React.useEffect(() => {
    if (filmRoomOn()) return; // the room opens its own
    const j = all.findIndex((f) => f.client && `#${markOf(f.client)}` === location.hash);
    if (j < 1) return;
    const phone = matchMedia("(max-width: 800px)").matches;
    document.querySelectorAll(phone ? ".mo-stack .mo-row" : ".mo-steps > div")[j]?.scrollIntoView({ block: phone ? "center" : "start" });
  }, [all]);
  const room = useFilmRoom();
  /* The page ends on an ask, as a project page does: the job it is for (music video) and the next discipline. */
  const ask = (
    <div className="mo-end">
      <div className="pj-ask">
        <div>
          <h2>Make a film with me</h2>
          <p className="mute">Music videos, brand films and BTS. Tell me the song or the brief.</p>
        </div>
        <div className="pj-ask-b">
          <Link className="btn fill" href="/contact/form?type=video&ref=Motion">
            Inquire
          </Link>
          {onwards ? (
            <Link className="btn" href={onwards.href}>
              Next · {onwards.name}
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
  if (room)
    return (
      <div className="v3 contents">
        <section className="v3page" id="p-video">
          <FilmRoom films={all} slugOf={anchorOf}>
            {ask}
          </FilmRoom>
          <PageFoot />
        </section>
      </div>
    );
  return (
    <div className="v3 contents">
      <section className="v3page" id="p-video">
        {/* One h1 for both layouts; their visible copies of the line are aria-hidden. */}
        {/* ds: drawn both ways (ds.css gates it), so the head is in the server's page and nothing moves after hydration. */}
        <div className="pg-head">
          <DsEye path="Portfolio · Motion" right={`${pad(all.length)} films`} />
          <h1 className="pg-t">
            Motion<span className="sr-only"> · {pad(all.length)} films</span>
          </h1>
          <DsMeta>
            <span>01 {all[0].title}</span>
          </DsMeta>
        </div>
        <Desk films={all} onPlay={setPlaying} />
        <Stack films={all} />
        {ask}
        <PageFoot />
      </section>
      <Player v={playing} list={all} onGo={setPlaying} onClose={close} />
    </div>
  );
}
