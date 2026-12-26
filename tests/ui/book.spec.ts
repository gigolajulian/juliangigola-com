import { expect, test } from "@playwright/test";
import { CONFIRM, errorsOn, open, pickTime, RATIOS, SHORT, upright } from "./ratios";

/* The /book time picker, at the six ratios and the short desktop where
   it draws at 80%. Times come from fixtures (`open`, ratios.ts). Never submitted: the
   form is opened and filled "QA TEST", then Change takes it back. The Month calendar is what visitors get;
   the picker before it stays the way back (`?daypick=0`, lib/flags/daypick.ts), so both are driven. */

for (const r of [...RATIOS, SHORT]) {
  test(`/book picks a time on the old picker at ${r.name}`, async ({ browser, browserName }) => {
    const { ctx, page } = await open(browser, browserName, r);
    const errors = errorsOn(page);
    await page.goto("/book?session=headshots&daypick=0", { waitUntil: "load" });
    if (await upright(page, r, browserName)) return ctx.close();
    const confirm = page.getByRole("button", { name: CONFIRM });
    await page.locator("[data-day]").first().waitFor({ timeout: 30_000 });

    // JG V3 (master stepper): it opens on the first open day and time, but
    // Continue waits until the visitor picks a time (#1833).
    await expect(confirm).toBeDisabled();
    await page.locator("[data-day]:not([disabled]):visible").first().click();
    await pickTime(page);
    await expect(confirm).toBeEnabled();
    const picked = await page.locator("[data-slot][aria-pressed=true]").getAttribute("aria-label");

    // The picker never scrolls inside itself, nor the page sideways. The one
    // exception: in a wide editorial card the times run in their own column
    // beside the month and scroll there (2026-10-21), the month never does.
    // The V3 stepper (`.f-main`) or the classic card's region.
    const inner = await page
      .locator("[role=region].tp, .flow .f-main")
      .first()
      .evaluate(
        (e) =>
          [e, ...e.querySelectorAll("*")].filter(
            (n) =>
              !n.classList.contains("ed-times") &&
              /(auto|scroll)/.test(getComputedStyle(n).overflowY) &&
              n.scrollHeight > n.clientHeight + 1,
          ).length,
      );
    expect(inner, "picker scrolls inside").toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "sideways scroll").toBe(true);

    // Scrolled to the end: Confirm on screen, above the footer, and no time under its bar.
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    // at the end, and held there over two frames
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              new Promise<boolean>((done) => {
                const y = scrollY;
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => done(scrollY === y && scrollY + innerHeight >= document.documentElement.scrollHeight - 1)),
                );
              }),
          ),
        { message: "scrolled to the end" },
      )
      .toBe(true);
    const c = await confirm.evaluate((b) => {
      const q = b.getBoundingClientRect(),
        bar = b.parentElement!.getBoundingClientRect();
      const foot = document.querySelector("footer")?.getBoundingClientRect();
      const slots = [...document.querySelectorAll("[data-slot]")].filter(
        (n) => (n as HTMLElement).offsetParent && !n.closest('[aria-hidden="true"]'),
      );
      const last = Math.max(...slots.map((n) => n.getBoundingClientRect().bottom));
      const bp = document.querySelector(".book-page");
      const zoom = bp ? parseFloat(getComputedStyle(bp).zoom) || 1 : 1;
      return {
        top: q.top,
        bottom: q.bottom,
        barTop: bar.top,
        footTop: foot?.top ?? Infinity,
        gap: bar.top - last,
        zoom,
        ed: !!b.closest(".ed"),
      };
    });
    expect(c.bottom, "Confirm on screen").toBeLessThanOrEqual(r.height + 1);
    expect(c.bottom, "Confirm above the footer").toBeLessThanOrEqual(c.footTop + 1);
    // The 24px under the times is the classic card's bar; the editorial card has its own floor.
    if (!c.ed) expect(c.gap, "last time clear of the Confirm bar").toBeGreaterThanOrEqual(Math.floor(24 * c.zoom) - 0.5);

    // The form opens after Confirm's orbs, and Change keeps the pick.
    await confirm.click();
    const name = page.locator('input[name="first"], input[name="name"]').first();
    await expect(name).toBeVisible({ timeout: 5000 });
    await name.fill("QA TEST");
    // "Back" in the V3 stepper, "Change" on the classic card.
    await page.getByRole("button", { name: /^(change|back)$/i }).click();
    await expect(page.locator("[data-slot][aria-pressed=true]")).toHaveAttribute("aria-label", picked!);
    await expect(confirm).toBeEnabled();

    // Another session starts over.
    await page.evaluate(() => scrollTo(0, 0));
    // the tiles sit behind the session line's Change (booking mock, pick B)
    await page.locator(".sline-chg").click();
    await page.locator(".stabs button[aria-checked=false]").first().click();
    await page.locator("[data-day]").first().waitFor({ timeout: 30_000 });
    await expect(confirm).toBeDisabled();
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test(`/book picks a time on the Month calendar at ${r.name}`, async ({ browser, browserName }) => {
    const { ctx, page } = await open(browser, browserName, r);
    const errors = errorsOn(page);
    await page.goto("/book?session=headshots", { waitUntil: "load" });
    if (await upright(page, r, browserName)) return ctx.close();
    const confirm = page.getByRole("button", { name: CONFIRM });
    await page.locator("[data-day]").first().waitFor({ timeout: 30_000 });

    // The soonest time counts as picked (Julian: "Keep it"), and Continue names it.
    await expect(confirm).toBeEnabled();
    const soonest = await confirm.innerText();

    // Another day opens its times in place and folds the other weeks out of reach.
    const day = page.locator("[data-day][aria-pressed=false]:visible").first();
    const date = (await day.getAttribute("data-day"))!;
    await day.click();
    await expect(page.locator(`[data-day="${date}"]`)).toHaveAttribute("aria-expanded", "true");
    await pickTime(page, true);
    // the fixtures' last time is 5:30 PM; the pill names that and the day tapped
    const named = new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    await expect(confirm).toHaveAccessibleName(`Continue ${named}, 5:30 PM`);
    const picked = await page.locator("[data-slot][aria-pressed=true]").getAttribute("aria-label");

    // Nothing scrolls inside the picker, nor the page sideways.
    const inner = await page
      .locator(".flow .f-main")
      .first()
      .evaluate(
        (e) =>
          [e, ...e.querySelectorAll("*")].filter(
            (n) => /(auto|scroll)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1,
          ).length,
      );
    expect(inner, "picker scrolls inside").toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "sideways scroll").toBe(true);

    // Continue follows the times: under the last one, above the footer, with nothing over it once scrolled to.
    await confirm.scrollIntoViewIfNeeded();
    const reach = () =>
      confirm.evaluate((b) => {
        const q = b.getBoundingClientRect();
        const hit = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2);
        const slots = [...document.querySelectorAll("[data-slot]")].map((n) => n.getBoundingClientRect().bottom);
        const foot = document.querySelector("footer")?.getBoundingClientRect().top ?? Infinity;
        return {
          inView: q.top >= 0 && q.bottom <= innerHeight + 1,
          onTop: !!hit && b.contains(hit),
          underTimes: q.top - Math.max(...slots) >= 12,
          aboveFooter: q.bottom <= foot + 1,
        };
      });
    await expect.poll(reach).toEqual({ inView: true, onTop: true, underTimes: true, aboveFooter: true });

    // Back from the form keeps the pick, and the day as it was left.
    await confirm.click();
    const name = page.locator('input[name="first"], input[name="name"]').first();
    await expect(name).toBeVisible({ timeout: 5000 });
    await name.fill("QA TEST");
    await page.getByRole("button", { name: /^(change|back)$/i }).click();
    await expect(page.locator("[data-slot][aria-pressed=true]")).toHaveAttribute("aria-label", picked!);
    await expect(confirm).toHaveAccessibleName(`Continue ${named}, 5:30 PM`);

    // Another session starts over, on its soonest time.
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator(".sline-chg").click();
    await page.locator(".stabs button[aria-checked=false]").first().click();
    await page.locator("[data-day]").first().waitFor({ timeout: 30_000 });
    await expect.poll(() => confirm.innerText()).toBe(soonest);
    await expect(page.locator("[data-slot]:visible")).toHaveCount(0);
    expect(errors).toEqual([]);
    await ctx.close();
  });
}
