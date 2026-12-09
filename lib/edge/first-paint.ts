/* ── the first paint: the JG cover from the first bytes (worker.ts) ───
 * Every page's stylesheets sit in <head>, and a browser paints nothing until they load: on a throttled phone,
 * 1.5 to 2s of black before the cover (QA, 2026-11-28, the 364 KB app sheet). Next gives no hook on those links,
 * so the Worker rewrites them on the way out: each one turns non-blocking (`media=print` until it loads, with a
 * preload so it keeps its high priority), and a few inline rules carry the first frame: the page's ground and the
 * cover's colours in both themes, and the page under hidden until every sheet applies. The cover sits outside
 * <body> (`jg-cover.ts`), so it paints at once; a visit without it gets the plain ground, never an unstyled page.
 * The values copy `app/styles/tokens.css` and `v3.css`; they apply only until the sheets load.
 * ─────────────────────────────────────────────────────────────── */
// the Workers runtime's own; the app's tsconfig carries no Workers types
type Tag = { getAttribute(n: string): string | null; setAttribute(n: string, v: string): void } & Record<"before" | "after" | "prepend", (html: string, o: { html: boolean }) => void>;
declare const HTMLRewriter: new () => { on(sel: string, h: { element(e: Tag): void }): InstanceType<typeof HTMLRewriter>; transform(r: Response): Response };

// `data-fp` is set by script, so a visit without JavaScript never waits on sheets that will not switch
const WAIT = "html[data-fp]:has(link[data-precedence][media=print])";
export const FIRST_PAINT_CSS =
  `${WAIT}{--bg:oklch(0.145 0.003 70);--ink:oklch(0.955 0.004 80);--mono:ui-monospace,monospace;background:var(--bg)}` +
  `${WAIT}[data-theme=light]{--bg:oklch(0.945 0.003 250);--ink:oklch(0.185 0.003 70)}` +
  // what is under <body>, not <body> itself: Safari shows nothing of a new page until its <body> is visible, or until load
  `${WAIT} body>*{display:none}`;

/* Only where the cover is likely to show, by the rules in `layout.tsx` (its head script decides for sure): a first
   arrival on an inner page. Elsewhere the page would sit hidden on the ground for as long as the blocking sheets
   took anyway, but its scripts would load alongside them, so the page would show later (QA preview,
   throttled: first paint 2.2s became 4.0s without the cover). `?fp=0` serves the page as Next wrote it, to compare. */
export function getsCover(req: Request): boolean {
  const u = new URL(req.url);
  if (/[?&](fp|intro)=0/.test(u.search) || /^\/($|book|admin|proof|delivery|contract)/.test(u.pathname) || /^(admin|leads)\./.test(u.hostname)) return false;
  // a link from another site, a typed address or a new tab; a page reached inside the site is a client navigation anyway
  return /[?&]intro=1/.test(u.search) || req.headers.get("sec-fetch-site") !== "same-origin";
}

export function firstPaint(req: Request, res: Response): Response {
  if (!res.headers.get("content-type")?.startsWith("text/html") || !getsCover(req)) return res;
  return new HTMLRewriter()
    .on("head", { element: (e) => void e.prepend(`<script>document.documentElement.dataset.fp=""</script><style>${FIRST_PAINT_CSS}</style>`, { html: true }) })
    .on("link[rel=stylesheet][data-precedence]", {
      element(e) {
        const href = e.getAttribute("href");
        if (!href || e.getAttribute("media")) return;
        e.before(`<link rel="preload" as="style" href="${href}">`, { html: true });
        e.setAttribute("media", "print");
        // a sheet that fails still lets the page show, as it would have before
        e.setAttribute("onload", "this.media='all'");
        e.setAttribute("onerror", "this.media='all'");
        // without JavaScript nothing switches the media back: the plain blocking link
        e.after(`<noscript><link rel="stylesheet" href="${href}"></noscript>`, { html: true });
      },
    })
    .transform(res);
}
