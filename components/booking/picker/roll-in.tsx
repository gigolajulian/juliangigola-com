"use client";

import * as React from "react";
import { Icon } from "@/components/site/icon";
import { keepNames } from "@/lib/keep-names";
import { daypickOn } from "@/lib/flags/daypick";
import { pacific } from "@/lib/booking/sky";

/* ── the Month picker's wait: its own dates roll in ───────────────
 * Julian, 2026-12-27, from three mocks ("A"). The month and the dates are known before the times are: they roll and
 * lock in place at once and wait dimmed, where `day-picker.tsx` draws them, and the open days light up in it
 * (`data-lit`, daypick.css) when the times land. `?loader=split` brings back the JG cover (`jg-cover.ts`).
 * ─────────────────────────────────────────────────────────────── */

/** The Month picker opens with its dates rolling in (client only). */
export const rollOn = () => daypickOn() && !/[?&]loader=/.test(location.search);

/** The visitor's clock is not San Jose's: the picker says so in a line over Continue, so its wait keeps the room. */
export const farOn = () => {
  const now = new Date();
  return Math.round(pacific(+now).hour * 60) % 1440 !== now.getHours() * 60 + now.getMinutes();
};

/** ms from the draw until the last date has locked in; the picker waits for it. */
const ROLL = 1000;

/* Draws this month's weeks into the waiting picker, once: the first page of `monthWeeks` (day-grid.ts), which a test
   holds it to. Sent to the page as source too (`ROLL_IN`): the page is prerendered, so only the visitor's browser knows
   today, and on a slow phone the scripts are seconds away. So it touches nothing but globals. */
export function drawDates(still: boolean) {
  const box = document.querySelector<HTMLElement>(".dp-wait .dp-roll:empty");
  const name = box?.parentElement?.querySelector(".dp-mo");
  if (!box || !name) return;
  const now = new Date(),
    y = now.getFullYear(),
    m = now.getMonth(),
    d = now.getDate();
  const reel = (a: (string | number)[]) =>
    `<span class="dp-r" style="height:${a.length}00%">${a.map((x) => `<b>${x}</b>`).join("")}</span>`;
  const month = (i: number, w: "long" | "short") => new Date(y, m + i, 1).toLocaleDateString("en-US", { month: w });
  const from = d - now.getDay();
  const rows = Math.max(5, Math.ceil((new Date(y, m + 1, 0).getDate() - from + 1) / 7));
  let html = "",
    seen = false;
  for (let r = 0; r < rows; r++) {
    html += '<div class="dp-seven">';
    for (let c = 0; c < 7; c++) {
      const day = new Date(y, m, from + r * 7 + c),
        n = day.getDate();
      // the days before the 1st are blank, as in the picker
      if (from + r * 7 + c < 1) html += "<span></span>";
      else {
        const label = n === 1 && seen ? `<u>${month(day.getMonth() - m + (day.getFullYear() - y) * 12, "short")}</u>` : "";
        html += `<span class="dp-d" style="--c:${c};--w:${r + c}"><i>${label}<span class="dp-c">${reel(still ? [n] : [((n + 10) % 31) + 1, ((n + 3) % 31) + 1, ((n + 16) % 31) + 1, n])}</span></i></span>`;
        seen = true;
      }
    }
    html += "</div>";
  }
  name.innerHTML = reel(still ? [month(0, "long")] : [month(-2, "long"), month(-1, "long"), month(0, "long")]);
  box.innerHTML = html;
  box.dataset.at = String(still ? -1e6 : performance.now());
}

/** The dates as the page is read (a script in the booking page's markup, `book.tsx`). */
export const ROLL_IN = keepNames(`(${drawDates.toString()})(matchMedia("(prefers-reduced-motion: reduce)").matches)`);
/** `rollOn`, for that script. */
export const ROLL_IF = `"daypick" in document.documentElement.dataset&&!/[?&]loader=/.test(location.search)`;

// one object, so React never writes the hosts again after the script has filled them
const EMPTY = { __html: "" };
/* Once a page load: a session changed under Change finds its dates standing. */
let rolled = false;

export function RollIn({ done, onDone }: { done: boolean; onDone: () => void }) {
  const box = React.useRef<HTMLDivElement>(null);
  const last = React.useRef(onDone);
  React.useEffect(() => {
    last.current = onDone;
  });
  // reached by a move inside the site, where React runs no script it inserts
  React.useLayoutEffect(() => {
    drawDates(rolled || matchMedia("(prefers-reduced-motion: reduce)").matches);
    rolled = true;
  }, []);
  React.useEffect(() => {
    if (!done) return;
    let t = setTimeout(
      () => {
        // the dim lets go first, from wherever it is, so no date jumps in brightness as the picker takes over
        const dim = [...(box.current?.querySelectorAll<HTMLElement>(".dp-d") ?? [])].map((d) => [d, +getComputedStyle(d).opacity] as const);
        if (!dim.some(([d, o]) => o < 1 && !!d.animate)) return last.current();
        for (const [d, opacity] of dim) {
          d.style.animation = "none";
          d.animate([{ opacity }, { opacity: 1 }], 150);
        }
        t = setTimeout(() => last.current(), 150);
      },
      Math.max(0, Number(box.current?.dataset.at) + ROLL - performance.now()),
    );
    return () => clearTimeout(t);
  }, [done]);
  return (
    <div className="dp dp-wait" aria-hidden="true">
      <div className="dp-top">
        <span className="dp-mo" suppressHydrationWarning dangerouslySetInnerHTML={EMPTY} />
        <span className="dp-ar" aria-disabled="true">
          <Icon name="left" />
        </span>
        <span className="dp-ar" aria-disabled="true">
          <Icon name="right" />
        </span>
      </div>
      <div className="dp-seven dp-wd">
        {[..."SMTWTFS"].map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </div>
      <div ref={box} className="dp-roll" suppressHydrationWarning dangerouslySetInnerHTML={EMPTY} />
    </div>
  );
}
