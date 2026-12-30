import { expect, test } from "@playwright/test";

/* /portfolio, the lens bar under the header: as the search row scrolls away its tools ride into the bar. The bar keeps
   its height (it grew 4px, and the page under it jumped), the tools fade in with the scroll (they popped in whole, so
   the toolbar showed twice), and the stuck bar touches the header, also when the header's height has a fraction. */
for (const width of [1440, 900, 390])
  test(`the lens bar stays whole while the page scrolls, ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/portfolio", { waitUntil: "load" });
    await page.waitForFunction(() => Object.keys(document.body).some((k) => k.startsWith("__reactFiber")));
    // what a display scale or a zoom gives: no whole pixels
    await page.addStyleTag({ content: ".v3 .site-hdr.site-hdr.site-hdr{height:60.4px!important;box-sizing:border-box}" });
    // settled first: the fonts move the row, and the smooth scroll starts once the page is idle
    await page.locator("html.lenis").waitFor({ state: "attached" });
    await page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))));
    const row = await page.evaluate(() => document.querySelector("#p-work .wtools")!.getBoundingClientRect().top + scrollY);
    const at = async (y: number) => {
      await page.evaluate((to) => scrollTo({ top: to, behavior: "instant" }), y);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
      // measured at rest: the header's glass fades in over up to .4s (navfx-in), longer than three frames on a fast machine
      await page.evaluate(() =>
        Promise.allSettled(
          document
            .querySelector(".site-hdr")!
            .getAnimations()
            .filter((a) => a.timeline === document.timeline)
            .map((a) => a.finished),
        ),
      );
      return page.evaluate(() => {
        const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        const tools = document.querySelector("#p-work .wlens .htools");
        return {
          bar: box("#p-work .wlens").height,
          grid: box("#p-work .wgrid").top + scrollY,
          gap: box("#p-work .wlens").top - box(".site-hdr").bottom,
          glass: [".site-hdr", "#p-work .wlens"].map((s) => getComputedStyle(document.querySelector(s)!).backdropFilter),
          sheet: getComputedStyle(document.querySelector("#p-work .wlens")!, "::before").backdropFilter,
          tools: tools ? Number(getComputedStyle(tools).opacity) : null,
        };
      });
    };
    const before = await at(Math.floor(row - 70));
    const half = await at(Math.round(row - 35));
    const stuck = await at(Math.ceil(row + 40));
    expect(before.tools).toBeNull();
    expect(half.tools, "half way in, half faded").toBeGreaterThan(0.1);
    expect(half.tools).toBeLessThan(0.9);
    expect(stuck.tools).toBe(1);
    // header and bar on one sheet: two blurs side by side show a join
    // blur(0px): what the header's finished fade-in (navfx-in) leaves of a "none"
    for (const g of stuck.glass) expect(g).toMatch(/^(none|blur\(0px\).*)$/);
    expect(stuck.sheet).toContain("blur(24px)");
    for (const s of [half, stuck]) {
      expect(s.bar, "the bar's height").toBeCloseTo(before.bar, 1);
      expect(s.grid, "the page under the bar").toBeCloseTo(before.grid, 1);
    }
    // up to 700 the header tucks away on the way down, and the bar rises to the top after it
    if (width > 700) expect(Math.abs(stuck.gap), "header to bar").toBeLessThan(0.05);
  });

/* The tabs' touch areas reached 2px under their row, so the row could scroll up and down as well: on an iPhone a sideways
   swipe slid the words off their line, and out of sight (Julian's recording, 2026-12-29). */
for (const width of [440, 390])
  test(`the lens row moves sideways only, ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/portfolio", { waitUntil: "load" });
    const rows = await page.evaluate(() =>
      ["#p-work .wtabs", "#p-work .wchips"].map((s) => {
        const el = document.querySelector(s)!;
        el.scrollTo({ left: 60, top: 60, behavior: "instant" });
        return { y: el.scrollTop, x: el.scrollLeft, spare: el.scrollHeight - el.clientHeight, overflow: getComputedStyle(el).overflowY };
      }),
    );
    expect(rows[0].x, "the tabs still scroll sideways").toBeGreaterThan(0);
    for (const r of rows) expect(r).toMatchObject({ y: 0, spare: 0, overflow: "hidden" });
  });
