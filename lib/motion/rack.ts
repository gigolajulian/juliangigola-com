/* The project page's opening: the photo pulls from blur to sharp and settles back, like a lens finding its subject, while
   the title is there and sharp from the start (Julian's pick "2 Focus", 2026-12-22). Runs once per page opened.

   Nothing blurs while it runs. The photo is copied to small canvases, each softer than the last, laid over it at its own
   crop, and they lift one after another: live blur dropped to 200ms frames on a desktop. The softness comes from
   drawing small and stretching back up, not from canvas `filter`, which Safari does not apply.

   Self-contained on purpose: no imports and nothing from this module's scope, because components/portfolio/project.tsx
   also prints it into the page (`toString`) to run before the first paint. `box` is the photo's empty `.pj-rack` cover: it
   holds the photo's colour (ds.css, `data-hold`) until the photo has loaded, then the copies. If anything fails, or the
   photo takes over 4s, the cover goes and the photo is simply there. */
export function rack(box: HTMLElement | null, cold?: boolean) {
  const img = box?.parentElement?.querySelector("img");
  if (!box || !img || box.dataset.ran !== undefined) return;
  box.dataset.ran = "";
  // Back to a page already seen: no second opening. In the app `data-go` says a link opened it (page-fly.tsx).
  const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  if (cold ? nav?.type === "back_forward" : !("go" in box.dataset)) return;
  if (!img.animate) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    img.animate({ opacity: [0.35, 1] }, { duration: 300, easing: "ease-out" });
    return;
  }
  box.dataset.hold = "";
  let over = false;
  const end = () => {
    over = true;
    delete box.dataset.hold;
    box.replaceChildren();
  };
  const late = setTimeout(end, 4000);
  const loaded = img.complete
    ? Promise.resolve()
    : new Promise<unknown>((r) => {
        img.addEventListener("load", r, { once: true });
        img.addEventListener("error", r, { once: true });
      });
  loaded
    .then(() => img.decode())
    .then(() => {
      if (over) return;
      clearTimeout(late);
      const ratio = img.naturalHeight / img.naturalWidth;
      const draw = (from: CanvasImageSource, w: number) => {
        const c = document.createElement("canvas");
        c.width = Math.round(w);
        c.height = Math.max(1, Math.round(w * ratio));
        const x = c.getContext("2d")!;
        x.imageSmoothingQuality = "high";
        x.drawImage(from, 0, 0, c.width, c.height);
        return c;
      };
      const base = draw(img, 512);
      const at = getComputedStyle(img).objectPosition;
      // how small each copy is drawn (smaller is softer), and when it lifts; the softest is on top and goes first
      const copies = [
        [150, 620],
        [68, 420],
        [34, 220],
        [18, 60],
      ].map(([w, delay]) => {
        let c = base;
        while (c.width > w * 2) c = draw(c, c.width / 2);
        c = draw(c, w);
        while (c.width < 512) c = draw(c, c.width * 2); // by twos: one long stretch shows the pixel grid
        c.style.objectPosition = at;
        return { c, delay };
      });
      box.replaceChildren(...copies.map((k) => k.c));
      delete box.dataset.hold;
      const run = (wait: number) => {
        const settle: KeyframeAnimationOptions = { duration: 1200, delay: wait, fill: "backwards", easing: "cubic-bezier(.23,1,.32,1)" };
        const from = { transform: ["scale(1.07)", "none"] };
        for (const { c, delay } of copies) {
          c.animate(from, settle);
          c.animate({ opacity: [1, 0] }, { duration: 300, delay: wait + delay, fill: "forwards" });
        }
        img.animate(from, settle).finished.then(end, end);
      };
      // Under the first visit's JG cover (jg-cover.ts) it waits, soft, and starts once the cover is on its way up
      const root = document.documentElement;
      if (root.dataset.coverHold === undefined) return run(0);
      const up = new MutationObserver(() => {
        if (root.dataset.coverHold !== undefined) return;
        up.disconnect();
        run(350);
      });
      up.observe(root, { attributeFilter: ["data-cover-hold"] });
    })
    .catch(() => {
      clearTimeout(late);
      end();
    });
}
