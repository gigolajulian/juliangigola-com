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

const WAIT = "html:has(link[data-precedence][media=print])";
export const FIRST_PAINT_CSS =
  `${WAIT}{--bg:oklch(0.145 0.003 70);--ink:oklch(0.955 0.004 80);--mono:ui-monospace,monospace;background:var(--bg)}` +
  `${WAIT}[data-theme=light]{--bg:oklch(0.945 0.003 250);--ink:oklch(0.185 0.003 70)}` +
  `${WAIT} body{display:none}`;

// `?fp=0` serves the page as Next wrote it, to compare
export function firstPaint(req: Request, res: Response): Response {
  if (!res.headers.get("content-type")?.startsWith("text/html") || /[?&]fp=0/.test(req.url)) return res;
  return new HTMLRewriter()
    .on("head", { element: (e) => void e.prepend(`<style>${FIRST_PAINT_CSS}</style>`, { html: true }) })
    .on("link[rel=stylesheet][data-precedence]", {
      element(e) {
        const href = e.getAttribute("href");
        if (!href || e.getAttribute("media")) return;
        e.before(`<link rel="preload" as="style" href="${href}">`, { html: true });
        e.setAttribute("media", "print");
        // a sheet that fails still lets the page show, as it would have before
        e.setAttribute("onload", "this.media='all'");
        e.setAttribute("onerror", "this.media='all'");
        // without JavaScript nothing switches the media back: the plain blocking link, and the page shown
        e.after(`<noscript><link rel="stylesheet" href="${href}"><style>body{display:revert!important}</style></noscript>`, { html: true });
      },
    })
    .transform(res);
}
