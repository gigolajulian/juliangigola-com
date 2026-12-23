"use client";

import * as React from "react";
import Image, { getImageProps } from "next/image";
import { scrollTop } from "@/components/site/smooth-scroll";
import { CHAPTERS, chapterAt, chapterDone, type Chapter } from "@/lib/work/chapters";
import { captionsOff, captionsOn, creditOf, embedUrl, posterFor, sectionName, vimeoCaptionsOff, type Video } from "@/lib/work/videos";
import { THEME_COLOR } from "@/lib/theme-color";
import { pad } from "@/lib/utils";

/* The film room (lib/flags/filmroom.ts, app/styles/film-room.css; Julian's pick, the full wall, 2026-12-23). The film takes
   the screen, with every title on it: pointing at one shows its film. The stills along the foot are its chapters, they fill
   as it plays and a press jumps to one; whatever is not playing is grey. While it plays the page is black (`data-lights` on
   the root) and the titles leave; paused or over they come back. No player loads before a press. Sound is off until it is
   asked for, then stays on from film to film. The players are YouTube's and Vimeo's with their controls off; the bar here
   drives them over postMessage. */

const FILM_SIZES = "100vw";
const STILL_SIZES = "(min-width: 700px) 150px, 40vw";

const clock = (s: number) => `${pad(Math.floor(s / 60))}:${pad(Math.floor(s % 60))}`;
const now = () => Date.now();
/** The bar, which from 700 hides until a film has started (film-room.css). */
const BAR = ".fr-ctl";
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const lineOf = (v: Video) => (v.id === "reel" ? "Reel" : [sectionName(v.section), creditOf(v), v.year].filter(Boolean).join(" · "));
/** Never offered as the next film: an hour long (Julian). */
const LONG = "youtube-bqw03DYQavM";
/** A film added in /admin before it has chapters here: one, the whole film. */
const chaptersOf = (v: Video) => CHAPTERS[v.id] ?? { dur: 0, list: [{ at: 0, name: "Opening" }] };

const srcOf = (v: Video, sound: boolean, at: number) =>
  v.provider === "youtube"
    ? `${embedUrl(v)}&controls=0&enablejsapi=1&iv_load_policy=3&cc_load_policy=0${sound ? "" : "&mute=1"}${at ? `&start=${Math.floor(at)}` : ""}`
    : `${embedUrl(v)}&controls=0&api=1${sound ? "" : "&muted=1"}${at ? `#t=${Math.floor(at)}s` : ""}`;

/** The poster in the size the page will ask for, decoded, so the film on screen stays until the next one can be drawn. */
const ready = (src: string | null) => {
  if (!src) return Promise.resolve();
  const { props } = getImageProps({ src, alt: "", fill: true, sizes: FILM_SIZES });
  const im = new window.Image();
  im.sizes = props.sizes ?? "";
  im.srcset = props.srcSet ?? "";
  im.src = props.src;
  return Promise.race([im.decode().catch(() => {}), new Promise((r) => setTimeout(r, 2000))]);
};

/** The page black, and the phone's browser bars with it. */
const lights = (down: boolean) => {
  const root = document.documentElement;
  if (down === "lights" in root.dataset) return;
  root.toggleAttribute("data-lights", down);
  if (down) root.setAttribute("data-lit", ""); // from now on the words cross over with the ground (film-room.css)
  for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    m.content = down ? "#000" : THEME_COLOR[root.dataset.theme === "light" ? "light" : "dark"]; // as chrome.tsx paints it
  }
};

function Stills(props: { film: Video; list: Chapter[]; cur: number; at: number; dur: number; onPick: (i: number) => void }) {
  const { film, list, cur, at, dur, onPick } = props;
  const box = React.useRef<HTMLOListElement>(null);
  /* Keeps the playing chapter in view inside its own strip, never the page; not while a pointer is on it. */
  React.useEffect(() => {
    const s = box.current;
    const l = s?.children[cur] as HTMLElement | undefined;
    if (!s || !l || s.matches(":hover")) return;
    s.scrollTo({
      top: l.offsetTop - (s.clientHeight - l.offsetHeight) / 2,
      left: l.offsetLeft - (s.clientWidth - l.offsetWidth) / 2,
      behavior: calm() ? "auto" : "smooth",
    });
  }, [cur, film]);
  return (
    <ol className="fr-st" data-long={list.length > 9 || undefined} ref={box} aria-label="Chapters">
      {list.map((c, i) => {
        const src = c.still ?? (i ? null : posterFor(film));
        return (
          <li key={c.at}>
            <button
              type="button"
              className="fr-ch"
              aria-current={i === cur || undefined}
              aria-label={`Chapter ${i + 1}, ${c.name}, ${clock(c.at)}`}
              style={{ "--p": chapterDone(list, i, at, dur) } as React.CSSProperties}
              onClick={() => onPick(i)}
            >
              <span className="fr-f" data-bare={src ? undefined : ""}>
                {src ? <Image src={src} alt="" fill sizes={STILL_SIZES} /> : null}
              </span>
              <span className="fr-c">
                <span>{pad(i + 1)}</span>
                <span>{c.name}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** `slugOf`: a film's anchor (/portfolio/video#pear-vc), or "" for none. `children`: what follows the wall. */
export function FilmRoom({ films, slugOf, children }: { films: Video[]; slugOf: (v: Video) => string; children?: React.ReactNode }) {
  const [i, setI] = React.useState(0);
  const [phase, setPhase] = React.useState<"rest" | "started" | "done">("rest");
  // The player on screen: made by a press, gone when its film ends or another one opens.
  const [run, setRun] = React.useState<{ key: number; src: string } | null>(null);
  const [on, setOn] = React.useState(false); // frames are moving
  const [live, setLive] = React.useState(false); // they have moved: the still comes off
  const [sound, setSound] = React.useState(false);
  const [cc, setCc] = React.useState(false);
  const [full, setFull] = React.useState(false);
  const [idle, setIdle] = React.useState(false);
  // The browser wants the press on the player itself (iPhone, sound): the clear layer steps aside until it plays.
  const [handOff, setHandOff] = React.useState(false);
  const [at, setAt] = React.useState(0);
  const [length, setLength] = React.useState(0);
  const frame = React.useRef<HTMLIFrameElement>(null);
  const hit = React.useRef<HTMLButtonElement>(null);
  const turn = React.useRef(0); // the newest film asked for wins
  const runs = React.useRef(0); // a new frame for every start: a reused one still carries the last player's messages
  const ending = React.useRef(0); // a film that ended waits for the next still; any press since then calls that off
  const aimed = React.useRef(0); // the title last pointed at, or the film last opened
  const going = React.useRef(false); // a press to play waits for its film's still: pointing at another title does not cancel it
  const seekOnPlay = React.useRef(0);
  const unmutedAt = React.useRef(0);

  const v = films[i];
  const { list, dur: known, cc: hasCc } = chaptersOf(v);
  const dur = length || known;
  const cur = chapterAt(list, at);
  let n = i;
  do n = (n + 1) % films.length;
  while (films[n].id === LONG);
  const next = films[n];

  const post = (yt: string, args: unknown[], vimeo: string, value?: unknown) =>
    frame.current?.contentWindow?.postMessage(
      JSON.stringify(v.provider === "youtube" ? { event: "command", func: yt, args } : { method: vimeo, value }),
      "*",
    );
  /* A control about to hide hands the focus to the film, so it never falls back to the top of the page. */
  const keep = (parts: string) => {
    if (document.activeElement?.closest(parts)) hit.current?.focus({ preventScroll: true });
  };
  const resume = () => {
    keep(".fr-films"); // the titles leave as it plays
    post("playVideo", [], "play");
  };
  const pause = () => {
    unmutedAt.current = 0; // this pause is the visitor's, not the browser's
    post("pauseVideo", [], "pause");
  };
  const mute = (off: boolean) => post(off ? "mute" : "unMute", [], "setMuted", off);

  const mark = (film: Video) => {
    const slug = slugOf(film);
    history.replaceState(history.state, "", `${location.pathname}${location.search}${slug ? `#${slug}` : ""}`);
  };
  const mount = (film: Video, from: number, loud: boolean) => {
    turn.current++;
    ending.current++;
    mark(film);
    going.current = false;
    keep(".fr-over, .fr-films");
    seekOnPlay.current = from;
    setSound(loud);
    setAt(from);
    setLive(false);
    setHandOff(false);
    setPhase("started");
    setRun({ key: ++runs.current, src: srcOf(film, loud, from) });
  };
  const open = async (to: number, play: boolean, { loud = sound, anchor = true } = {}) => {
    const mine = ++turn.current;
    aimed.current = to;
    going.current = play;
    await ready(posterFor(films[to]));
    if (mine !== turn.current) return;
    if (!play) keep(BAR);
    ending.current++;
    setI(to);
    setRun(null);
    setOn(false);
    setLive(false);
    setAt(0);
    setLength(0);
    setPhase("rest");
    if (anchor) mark(films[to]);
    if (play) mount(films[to], 0, loud);
  };
  /* Pointing at a title shows its film. On a move, never on the list appearing under a still pointer. */
  const aim = (k: number) => {
    if (phase !== "started" && !going.current && k !== aimed.current) void open(k, false, { anchor: false });
  };
  const pick = (k: number) => {
    scrollTop();
    if (k !== i || phase === "done") void open(k, true);
    else if (run) resume();
    else mount(v, at, sound);
  };
  const toggle = () => {
    if (phase === "done") void open(n, true);
    else if (phase === "rest") mount(v, at, sound);
    else if (on) pause();
    else resume();
  };
  const seek = (to: number) => {
    ending.current++;
    const t = Math.max(0, Math.min(dur - 0.5, to));
    setAt(t);
    if (!run) return setPhase("rest"); // a place to start from
    seekOnPlay.current = live ? 0 : t;
    post("seekTo", [t, true], "setCurrentTime", t);
  };
  const chapter = (k: number) => {
    if (!list[k]) return;
    if (!run) return mount(v, list[k].at, sound);
    seek(list[k].at);
    if (!on) resume();
  };
  const switchSound = () => {
    if (run) mute(sound);
    unmutedAt.current = !sound && on ? now() : 0;
    setSound(!sound);
  };
  const switchCc = () => {
    const w = frame.current?.contentWindow;
    if (!cc) captionsOn(w, v.provider);
    else if (v.provider === "youtube") captionsOff(w);
    else vimeoCaptionsOff(w);
    setCc(!cc);
  };
  /* The browser's own full screen where it is allowed; the whole window where it is not (iPhone). */
  const switchFull = () => {
    const to = !full;
    if (to) keep(".fr-films, .fr-st");
    else if (phase !== "started") keep(BAR);
    setFull(to);
    if (to) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
  const over = async () => {
    const mine = ++ending.current;
    setOn(false);
    setFull(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    await ready(posterFor(next));
    if (mine !== ending.current) return;
    keep(BAR);
    aimed.current = -1; // the picture is the next film's now
    setRun(null);
    setLive(false);
    setAt(0);
    setPhase("done");
  };

  /* ── the player's own reports ── */
  const playing = React.useEffectEvent(() => {
    setLive(true);
    setHandOff(false);
    setOn(true);
    if (seekOnPlay.current) {
      post("seekTo", [seekOnPlay.current, true], "setCurrentTime", seekOnPlay.current);
      seekOnPlay.current = 0;
    }
  });
  const paused = React.useEffectEvent(() => {
    setOn(false);
    // Paused by the browser the moment the sound came on: only a press on the player itself is allowed to play it.
    if (now() - unmutedAt.current < 1000) setHandOff(true);
  });
  const ended = React.useEffectEvent(() => void over());
  const time = React.useEffectEvent((t: number, d?: number) => {
    if (d) setLength(d);
    // Before the first frame the player reports 0, wherever it was told to start.
    if (!seekOnPlay.current) setAt(t);
  });
  const captions = React.useEffectEvent((w: Window) => {
    if (cc && hasCc) captionsOn(w, v.provider);
    else if (v.provider === "youtube") captionsOff(w);
    else vimeoCaptionsOff(w);
  });
  /* A press on Sound before the player was up went unheard: say it again. */
  const settle = React.useEffectEvent(() => mute(!sound));
  const refused = React.useEffectEvent(() => {
    if (live) return;
    // It would not start with sound: start it without. Not even that: the player's own button takes the press.
    if (sound) {
      setSound(false);
      mute(true);
      resume();
    } else setHandOff(true);
  });
  const key = run?.key;
  const yt = v.provider === "youtube";
  React.useEffect(() => {
    if (key === undefined) return;
    let heard = false;
    const waits: ReturnType<typeof setTimeout>[] = [];
    let state: unknown;
    let tries = 0;
    /* Not playing yet: still loading (YouTube's 3), or refused by the browser. Asked twice, with sound and then without. */
    const check = () => {
      if (state !== 3 || tries > 2) refused();
      if (tries++ < 4) waits.push(setTimeout(check, 3000));
    };
    const win = () => frame.current?.contentWindow;
    const say = (m: object) => win()?.postMessage(JSON.stringify(m), "*");
    const hello = () => {
      if (yt) return say({ event: "listening", id: 1 });
      for (const value of ["play", "pause", "timeupdate", "playProgress", "finish", "ended"]) say({ method: "addEventListener", value });
    };
    const knock = setInterval(() => (heard ? clearInterval(knock) : hello()), 250);
    const onMsg = (e: MessageEvent) => {
      if (!e.source || e.source !== win()) return;
      let m;
      try {
        m = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
      } catch {
        return;
      }
      if (!m?.event) return;
      if (!heard) {
        heard = true;
        hello();
        waits.push(setTimeout(check, 4000));
      }
      if (m.event === "ready" || m.event === "onReady" || m.event === "onApiChange") {
        if (!yt) hello();
        captions(win()!);
        if (m.event !== "onApiChange") settle();
      }
      const info = m.event === "infoDelivery" || m.event === "initialDelivery" ? m.info : undefined;
      const said = m.event === "onStateChange" ? m.info : info?.playerState;
      if (typeof said === "number") state = said;
      if (typeof info?.currentTime === "number") time(info.currentTime, info.duration);
      if (said === 1) playing();
      else if (said === 2) paused();
      else if (said === 0) ended();
      if (m.event === "timeupdate" || m.event === "playProgress") {
        time(m.data?.seconds ?? 0, m.data?.duration);
        if (m.event === "playProgress" && m.data?.seconds > 0) playing();
      } else if (m.event === "pause") paused();
      else if (m.event === "finish" || m.event === "ended") ended();
    };
    addEventListener("message", onMsg);
    return () => {
      clearInterval(knock);
      waits.forEach(clearTimeout);
      removeEventListener("message", onMsg);
    };
  }, [key, yt]);

  /* ── the lights ── They follow the player, not the press. A seek pauses it for a moment, so they wait before coming up. */
  const dimmer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  React.useEffect(() => {
    clearTimeout(dimmer.current);
    if (on) lights(true);
    else dimmer.current = setTimeout(() => lights(false), 150);
  }, [on]);
  React.useEffect(
    () => () => {
      // A still on its way must not open a film on the page they left for.
      turn.current++;
      ending.current++;
      clearTimeout(dimmer.current);
      lights(false);
    },
    [],
  );

  React.useEffect(() => {
    const out = () => !document.fullscreenElement && setFull(false);
    document.addEventListener("fullscreenchange", out);
    return () => document.removeEventListener("fullscreenchange", out);
  }, []);
  React.useEffect(() => {
    document.documentElement.toggleAttribute("data-film-full", full);
    return () => document.documentElement.removeAttribute("data-film-full");
  }, [full]);
  /* The bar and the header leave 2.5s after the last move. */
  React.useEffect(() => {
    if (!on) return;
    let t: ReturnType<typeof setTimeout>;
    const poke = () => {
      setIdle(false);
      clearTimeout(t);
      t = setTimeout(() => setIdle(true), 2500);
    };
    poke();
    const kinds = ["pointermove", "pointerdown", "keydown"] as const;
    kinds.forEach((k) => addEventListener(k, poke, { passive: true }));
    return () => {
      clearTimeout(t);
      kinds.forEach((k) => removeEventListener(k, poke));
    };
  }, [on]);
  /* While the film lies under the site header, the header sits clear on it (ds.css, `data-ds-over`), as on the homepage. */
  React.useEffect(() => {
    const html = document.documentElement;
    const wide = matchMedia("(min-width: 700px)");
    const lie = () => html.toggleAttribute("data-ds-over", wide.matches && (hit.current?.getBoundingClientRect().bottom ?? 0) > 60);
    lie();
    addEventListener("scroll", lie, { passive: true });
    addEventListener("resize", lie);
    return () => {
      removeEventListener("scroll", lie);
      removeEventListener("resize", lie);
      html.removeAttribute("data-ds-over");
    };
  }, []);

  /* A link to one film opens on it, and a new anchor on this page too. */
  const toAnchor = React.useEffectEvent(() => {
    const k = films.findIndex((f) => slugOf(f) && `#${slugOf(f)}` === location.hash);
    if (k > 0 && k !== i) void open(k, false, { anchor: false });
  });
  React.useEffect(() => {
    const go = () => toAnchor();
    go();
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, []);

  const onKey = React.useEffectEvent((e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    if (el.closest?.("input:not([type=range]), textarea, select, dialog, #pmenu, [contenteditable]")) return;
    if (document.body.style.overflow === "hidden") return; // the phone menu is open
    const k = e.key;
    if (k === " ") {
      // Space is the page's own once the film has scrolled away.
      if (el.closest?.("button, a, input") || (hit.current?.getBoundingClientRect().bottom ?? 0) < 80) return;
      e.preventDefault();
      toggle();
    } else if (k === "k") toggle();
    else if (k === "ArrowRight" || k === "ArrowLeft") {
      e.preventDefault();
      seek(at + (k === "ArrowRight" ? 5 : -5));
    } else if (k >= "1" && k <= "9") chapter(Number(k) - 1);
    else if (k === "n") void open(n, on);
    else if (k === "m") switchSound();
    else if (k === "c" && hasCc) switchCc();
    else if (k === "f") switchFull();
    else if (k === "Escape") {
      if (full) switchFull();
      else if (on) pause();
    }
  });
  React.useEffect(() => {
    const h = (e: KeyboardEvent) => onKey(e);
    addEventListener("keydown", h);
    return () => removeEventListener("keydown", h);
  }, []);

  const done = phase === "done";
  const poster = posterFor(done ? next : v);
  return (
    <div
      className="film-room"
      data-phase={phase}
      data-live={live || undefined}
      data-full={full || undefined}
      data-idle={(idle && on) || undefined}
    >
      <section className="fr-wall" aria-label="Film">
        <div className="fr-g fr-hd">
          <h1>Motion</h1>
          <p className="lbl mute">{films.length} films</p>
        </div>
        <div className="fr-g fr-scr">
          <div className="fr-box">
            {poster ? (
              <Image
                className="fr-pic"
                src={poster}
                alt={`Still from ${(done ? next : v).title}`}
                fill
                priority
                decoding="sync"
                sizes={FILM_SIZES}
              />
            ) : null}
            {run ? (
              <iframe
                key={run.key}
                ref={frame}
                src={run.src}
                title={v.title}
                tabIndex={-1}
                allow="autoplay; fullscreen; picture-in-picture"
              />
            ) : null}
            <button
              type="button"
              className="fr-hit"
              ref={hit}
              data-off={handOff || undefined}
              onClick={toggle}
              aria-label={done ? `Play ${next.title}` : `${on ? "Pause" : "Play"} ${v.title}`}
            />
            {phase !== "started" ? (
              <div className="fr-over">
                {done ? (
                  <>
                    <p className="lbl">Next film</p>
                    <p className="fr-t">{next.title}</p>
                  </>
                ) : (
                  <p className="lbl fr-line">
                    {lineOf(v)} · {clock(Math.round(dur))}
                  </p>
                )}
                <div className="fr-btns">
                  <button type="button" className="btn fill" onClick={() => (done ? void open(n, true) : mount(v, at, false))}>
                    {done ? "Play next" : "Play"}
                  </button>
                  <button type="button" className="btn" onClick={() => mount(v, done ? 0 : at, done ? sound : true)}>
                    {done ? "Watch again" : "Play with sound"}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
          <div className="fr-stw">
            <Stills film={v} list={list} cur={cur} at={at} dur={dur} onPick={chapter} />
          </div>
        </div>
        <div className="fr-g fr-ctl">
          <div className="fr-bar lbl">
            <button type="button" className="fr-w fr-pp" onClick={toggle}>
              <span>{on ? "Pause" : "Play"}</span>
            </button>
            <p className="fr-tm">
              {clock(at)} / {clock(Math.round(dur))}
            </p>
            <div className="fr-sk">
              <input
                type="range"
                min={0}
                max={dur || 1}
                step={0.1}
                value={at}
                onChange={(e) => seek(Number(e.target.value))}
                aria-label="Seek"
                aria-valuetext={`${clock(at)}, ${list[cur].name}`}
              />
              <div className="fr-tr" aria-hidden>
                {list.map((c, k) => (
                  <b
                    key={c.at}
                    data-on={k === cur || undefined}
                    style={
                      {
                        flexGrow: Math.max(0.01, (list[k + 1]?.at ?? dur) - c.at),
                        "--p": chapterDone(list, k, at, dur),
                      } as React.CSSProperties
                    }
                  />
                ))}
              </div>
            </div>
            <p className="fr-cn" aria-hidden>
              {pad(cur + 1)} {list[cur].name}
            </p>
            <button type="button" className="fr-w fr-sn" onClick={switchSound} aria-pressed={sound}>
              <span>{sound ? "Sound on" : "Sound off"}</span>
            </button>
            {hasCc ? (
              <button type="button" className="fr-w" onClick={switchCc} aria-pressed={cc}>
                <span>{cc ? "CC on" : "CC off"}</span>
              </button>
            ) : null}
            <button type="button" className="fr-w" onClick={switchFull}>
              <span>{full ? "Close" : "Full screen"}</span>
            </button>
            <button type="button" className="fr-w" onClick={() => void open(n, on)}>
              <span>Next film</span>
            </button>
          </div>
        </div>
        <div className="fr-g fr-ttl">
          <h2>{v.title}</h2>
          <p className="lbl mute">
            {lineOf(v)} · {clock(Math.round(dur))}
          </p>
        </div>
        <ol className="fr-films" aria-label="All films">
          {films.map((f, k) => (
            <li key={f.id}>
              <button
                type="button"
                aria-current={k === (done ? n : i) || undefined}
                onPointerMove={(e) => e.pointerType === "mouse" && aim(k)}
                onFocus={(e) => e.currentTarget.matches(":focus-visible") && aim(k)}
                onClick={() => pick(k)}
              >
                <span className="lbl">{pad(k + 1)}</span>
                <b>{f.title}</b>
              </button>
            </li>
          ))}
        </ol>
      </section>
      {/* Only this sinks as the footer comes up (foot.tsx), never the wall: the header is still on it. */}
      <div data-sink>{children}</div>
    </div>
  );
}
