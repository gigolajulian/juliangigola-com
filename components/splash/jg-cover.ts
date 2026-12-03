import { keepNames } from "@/lib/keep-names";

/* ── the JG cover: a first arrival on an inner page, and the booking wait
 * (the wipe, Julian 2026-11-30; `?loader=fill` keeps the J and G that fill,
 * `?loader=orb` the orb) ─────────────────────────────────────────────
 * Run as the page is read, so the first paint is the monogram on the page's
 * own ground, never the page and then a cover over it. The monogram
 * (logo/kit) sits alone in the middle of what shows, the page's name in
 * mono at the bottom left, and a hairline along the bottom edge follows the
 * load (`jg-load.tsx` on the booking wait, `drive` on an inner page), which
 * opens it with `reveal`. Outside React, at the end of <html>, so it can
 * leave without React noticing. A page whose wait never opens it gets it
 * faded away after 10 seconds.
 * ─────────────────────────────────────────────────────────────── */
// the monogram's ink, from logo/kit/icon.svg (0..2500 wide, 1530 tall)
const MONO =
  "M546 20Q403 20 278 -30Q153 -80 76.5 -187Q0 -294 0 -466V-472H404V-466Q404 -410 421 -371.5Q438 -333 470 -313.5Q502 -294 546 -294Q591 -294 622.5 -313.5Q654 -333 670 -372Q686 -411 686 -468V-1490H1084V-468Q1084 -323 1018.5 -213Q953 -103 832 -41.5Q711 20 546 20ZM1829.12 20Q1612.12 20 1447.62 -72.5Q1283.12 -165 1191.12 -336Q1099.12 -507 1099.12 -742Q1099.12 -988 1197.62 -1159.5Q1296.12 -1331 1461.12 -1420.5Q1626.12 -1510 1827.12 -1510Q1959.12 -1510 2072.62 -1472.5Q2186.12 -1435 2274.12 -1366Q2362.12 -1297 2415.62 -1203.5Q2469.12 -1110 2481.12 -998H2073.12Q2064.12 -1036 2043.62 -1066Q2023.12 -1096 1992.62 -1116.5Q1962.12 -1137 1922.62 -1147.5Q1883.12 -1158 1835.12 -1158Q1734.12 -1158 1662.12 -1109.5Q1590.12 -1061 1552.62 -969Q1515.12 -877 1515.12 -748Q1515.12 -617 1551.12 -524Q1587.12 -431 1657.62 -381.5Q1728.12 -332 1833.12 -332Q1925.12 -332 1986.62 -359Q2048.12 -386 2078.62 -435.5Q2109.12 -485 2109.12 -552L2179.12 -544H1839.12V-832H2499.12V-626Q2499.12 -422 2413.12 -277.5Q2327.12 -133 2175.62 -56.5Q2024.12 20 1829.12 20Z";
const MARKUP =
  `<style>@keyframes jg-in{from{opacity:0}}@media (prefers-reduced-motion:reduce){#jg-cover :is(.ink,.cap){animation:none!important}}</style>` +
  `<div class="gr" style="position:absolute;inset:0;background:var(--bg)"></div>` +
  // 52px tall on a phone, 72px on a laptop; 56px over the calendar (`cover`)
  `<div class="ink" style="position:absolute;left:50%;height:clamp(52px,5vw,72px);aspect-ratio:2500/1530;translate:-50% -50%;color:var(--ink);animation:jg-in .7s ease both">` +
    // an <img>, not inline SVG: Safari shows a new page only once it holds an image or 200 characters (or at load),
  // and the cover has 11 characters; the src is drawn in the ink's colour as it goes up (`place`)
  `<img alt="" data-d="${MONO}" style="display:block;width:100%;height:100%"></div>` +
  `<div class="cap" style="position:absolute;left:clamp(18px,2.2vw,32px);font:11px/1 var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--mute);white-space:nowrap;animation:jg-in .7s .15s ease both"></div>` +
  `<div class="ln" style="position:absolute;left:0;right:0;height:2px;background:color-mix(in srgb,var(--ink) 12%,transparent);overflow:hidden">` +
  `<u style="display:block;height:100%;background:var(--ink);transform-origin:0 0;transform:scaleX(0)"></u></div>`;

/* Lay the cover out on what shows: the whole screen runs past the toolbar
   (`cover`), so the monogram is centred on the window and the line and the
   caption sit on its bottom edge, not the cover's. The caption is the
   page's name from its title ("DARK MATTER | Julian Gigola"). Sent to the
   page as source (`toString`), so it touches nothing but globals. */
function place(d: HTMLElement) {
  const m = d.querySelector(".ink img") as HTMLImageElement;
  if (!m.src) {
    const ink = getComputedStyle(m).color;
    m.src = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -1510 2500 1530" width="2500" height="1530"><path fill="${ink}" d="${m.dataset.d}"/></svg>`);
  }
  const h = d.dataset.box === undefined ? innerHeight : d.clientHeight;
  (d.querySelector(".ink") as HTMLElement).style.top = `${h / 2}px`;
  (d.querySelector(".ln") as HTMLElement).style.top = `${h - 2}px`;
  const cap = d.querySelector(".cap") as HTMLElement;
  cap.style.top = `${h - 2 - Math.min(24, h * 0.04) - 11}px`;
  if (!cap.textContent) {
    const t = document.title.split(" | ")[0].trim();
    cap.textContent = t.length > 28 ? t.split(",")[0] : t;
  }
}

/* Puts the cover up, once. Sent to the page as source too (`JG_COVER`), so
   it takes its pieces as arguments and touches nothing but globals. */
function cover(lay: (d: HTMLElement) => void, markup: string) {
  const l = new URLSearchParams(location.search).get("loader");
  if ((l && l !== "split") || document.getElementById("jg-cover")) return;
  const d = document.createElement("div");
  d.id = "jg-cover";
  d.setAttribute("aria-hidden", "true");
  d.dataset.at = String(performance.now());
  /* Over the calendar only, on every screen: the steps, title, photo and
     cards show at once; it follows the calendar's box as it is drawn. A phone
     had the whole screen until Julian, 2026-11-21: "phone cover only on
     calendar". */
  // under the session cards (and the lines under them): where the calendar starts
  const top = (n: Element) => {
    let t = n.getBoundingClientRect().top;
    for (const c of n.children) {
      const b = c.getBoundingClientRect();
      if (b.height && !c.matches("[role=status], .f-in") && !c.querySelector(".cal-top")) t = Math.max(t, b.bottom);
    }
    return t;
  };
  // the whole screen only if the calendar is not in the page yet
  const f0 = document.querySelector("#p-flow .f-body");
  const box = f0 ? (d.dataset.box = "", true) : false;
  /* The whole screen runs 200px past the large viewport: on an iPhone the page draws to the bottom edge behind
     Safari's floating toolbar, past even 100lvh (754 of 874pt), and a band of it showed under the cover (QA on #1372,
     on /book too). The monogram stays centred on what shows (`place`). 100vh first for a browser without lvh. */
  d.style.cssText = box ? "position:absolute;z-index:5;overflow:hidden" : "position:fixed;inset:0 0 auto 0;height:calc(100vh + 200px);height:calc(100lvh + 200px);z-index:2147483000";
  d.innerHTML = markup;
  // smaller over the calendar
  if (box) (d.querySelector(".ink") as HTMLElement).style.height = "56px";
  document.documentElement.appendChild(d);
  /* The whole screen hides the page under it until the ink goes off (`reveal`, splash.css): Safari on an iPhone
     paints no fixed layer under its floating toolbar, however tall, and a strip of the booking page showed there
     (QA on #1372, /book). Set only once the cover is up; the 10s fallback below clears it too. */
  if (!box) document.documentElement.dataset.coverHold = "";
  let el: Element | null = null;
  const ro = box && window.ResizeObserver ? new ResizeObserver(() => go()) : null;
  const fit = () => {
    const n = document.querySelector("#p-flow .f-body");
    if (!n) return;
    if (n !== el) ro?.observe((el = n));
    // from under the session cards (and the lines under them) to the foot of the column: the cards stay clear, the calendar's Month switch is covered
    const r = n.getBoundingClientRect(), t = top(n), h = r.bottom - t;
    // hidden until the calendar gives it room: before that it was a 22px strip with the top of J and G peeking (JG - MAC)
    Object.assign(d.style, { left: `${r.left + scrollX}px`, top: `${t + scrollY}px`, width: `${r.width}px`, height: `${h}px`, visibility: h < 160 ? "hidden" : "" });
  };
  // `hand`: the picker is being drawn under it, so the mark holds still while the box grows to the calendar
  const go = () => {
    // gone (lifted, or removed early): it lets go of the page too
    if (!d.isConnected) {
      ro?.disconnect();
      return removeEventListener("resize", go);
    }
    if (box) fit();
    if (d.dataset.go === undefined && d.dataset.hand === undefined) lay(d);
  };
  go();
  if (document.fonts) document.fonts.ready.then(go);
  addEventListener("resize", go);
  setTimeout(() => {
    if (d.isConnected && d.dataset.go === undefined) {
      d.dataset.go = "";
      delete document.documentElement.dataset.coverHold;
      d.style.transition = "opacity .4s";
      d.style.opacity = "0";
      setTimeout(() => d.remove(), 400);
    }
  }, 10000);
}

/* The wipe (Julian, 2026-11-30: "match this everywhere but the homepage hero splash", the delivery splash): the line has
   finished (its driver fills it), turns black, then the cover wipes up off the page in one move, the line along its
   bottom as the edge and the monogram leading. The page under is already in place; nothing fades. Once per cover. */
export function reveal(cover: HTMLElement) {
  if (cover.dataset.go) return;
  cover.dataset.go = "";
  const unhold = () => delete document.documentElement.dataset.coverHold; // the page under shows again (splash.css)
  cover.style.pointerEvents = "none";
  const gr = cover.querySelector<HTMLElement>(".gr");
  if (!gr || !gr.animate) {
    unhold();
    return cover.remove();
  }
  // motion turned down: no wipe, a plain fade
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    unhold();
    cover.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: "linear", fill: "forwards" }).onfinish = () => cover.remove();
    return;
  }
  cover.querySelector(".ln u")?.animate([{ background: "#000" }], { duration: 200, easing: "linear", fill: "forwards" });
  setTimeout(() => {
    unhold();
    // the children move, not the cover: over the calendar the cover is a clipped box, so they wipe up inside it
    const H = cover.dataset.box === undefined ? innerHeight : cover.clientHeight;
    const wipe = { duration: 950, easing: "cubic-bezier(.76,0,.24,1)", fill: "forwards" } as const;
    // `at`: the translate it already has (the monogram is centred with -50% -50%)
    const up = (sel: string, by: number, at = ["0px", "0px"]) =>
      cover.querySelector(sel)?.animate([{ translate: at.join(" ") }, { translate: `${at[0]} calc(${at[1]} - ${by}px)` }], wipe);
    // the ground ends on the line, so the line is its edge (the whole-screen cover runs 200px past it, under the Safari toolbar)
    Object.assign(gr.style, { bottom: "auto", height: `${H}px` });
    up(".ln", H);
    up(".cap", H);
    up(".ink", H + innerHeight * 0.18, ["-50%", "-50%"]);
    gr.animate([{ translate: "0 0" }, { translate: `0 ${-H}px` }], wipe).onfinish = () => cover.remove();
  }, 220);
}

/* A first arrival on an inner page (`data-cover-intro`, `layout.tsx`, Julian 2026-11-21: "A, once per visit"): the
   cover is put up as the page is read and opened from here too, without waiting for the page's scripts. The line
   creeps as on the booking wait; once the page has loaded and the pictures on screen are decoded (6s at most),
   and the monogram has shown its least, it fills and the cover opens (`reveal`). */
function drive(open: (c: HTMLElement) => void) {
  const d = document.getElementById("jg-cover");
  if (!d) return;
  /* The page under is hidden while the cover holds (splash.css): Safari's toolbar glass showed it in a strip below
     the cover on an iPhone (QA on #1372). Set only once the cover is up, so a cover that fails never hides the page;
     released when the cut opens, or after 12s whatever happens. */
  const root = document.documentElement;
  root.dataset.coverHold = "";
  setTimeout(() => delete root.dataset.coverHold, 12000);
  const bar = d.querySelector<HTMLElement>(".ln u");
  const at = Number(d.dataset.at) || performance.now();
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // 0 waiting, -2 the page is in and settling, -1 ready to fill, then the time the fill started
  let readyAt = 0, from = 0, shown = 0;
  const onScreen = () =>
    [...document.images].filter((i) => {
      const r = i.getBoundingClientRect();
      return r.width > 0 && r.top < innerHeight && r.bottom > 0;
    });
  /* The cut opens onto the finished page (Julian, 2026-11-22: "the screen flashes after the monogram splash"): the
     pictures on screen decoded, and the browser done starting the page, so the cut runs on a free thread. Opened
     with the page still starting up, the cut dropped frames on a phone and jumped from J and G to the whole page. */
  const ready = () => {
    if (readyAt) return;
    readyAt = -2;
    const go = () => {
      if (readyAt === -2) readyAt = -1;
    };
    const idle = () => ("requestIdleCallback" in window ? requestIdleCallback(go, { timeout: 600 }) : setTimeout(go, 120));
    Promise.all(onScreen().map((i) => i.decode().catch(() => {}))).then(idle);
    setTimeout(go, 1500); // a picture that never decodes holds it no longer
  };
  const check = () => {
    if (document.readyState === "complete" && onScreen().every((i) => i.complete)) ready();
  };
  const read = () => {
    check();
    document.addEventListener("load", check, true);
    addEventListener("load", check, { once: true });
    setTimeout(ready, 6000); // a slow line: the page as it stands
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", read, { once: true });
  else read();
  const tick = (now: number) => {
    if (!d.isConnected) return document.removeEventListener("load", check, true);
    if (readyAt === -1 && (still || now - at >= 800)) {
      readyAt = now;
      from = shown;
    }
    if (readyAt <= 0) shown = 90 * (1 - Math.exp(-(now - at) / 900));
    else {
      const k = still ? 1 : Math.min(1, (now - readyAt) / 240);
      shown = from + (100 - from) * (1 - (1 - k) ** 3);
    }
    if (bar) bar.style.transform = `scaleX(${shown / 100})`;
    if (shown >= 100) {
      document.removeEventListener("load", check, true);
      setTimeout(() => open(d), 60);
      return;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** The cover as the page is read (a script in the booking page's markup). */
export const JG_COVER = keepNames(`(${cover.toString()})(${place.toString()},${JSON.stringify(MARKUP)})`);
/** The cover after a move inside the site, where React runs no script it inserts (QA on #1266). */
export const mountCover = () => cover(place, MARKUP);
/** The cover for a first arrival on an inner page, put up and opened as the page is read (`layout.tsx`). */
// `keepNames`: preview builds put `__name(...)` into these sources and the page has none (QA on #1372)
export const JG_INNER = keepNames(`${JG_COVER};(${drive.toString()})(${reveal.toString()})`);
