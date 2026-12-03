import * as React from "react";

/* The editorial card's drawn marks: plain elements, no state. */

/* Julian: the arrows more defined, larger. Drawn, not the font's. */
export const arrowMark = () => (
  <svg
    aria-hidden
    viewBox="0 0 22 16"
    className="h-4 w-[1.375rem]"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="square"
  >
    <path d="M20.5 8H2.5M6.5 5 2.5 8 6.5 11" />
  </svg>
);

/* Confirm's words turn into the orbs, then a check. */
export const okMarkOf = (ok: "" | "spin" | "tick") =>
  ok ? (
    <span aria-hidden className="tp-status absolute inset-0 m-auto size-6" data-ok={ok === "tick" ? "" : undefined}>
      {[
        ["1.1s", 6, 1],
        ["1.6s", 4.5, 0.7],
        ["0.9s", 3.5, 0.5],
      ].map(([d, size, o], n) => (
        <span
          key={n}
          className="tp-arm absolute inset-0"
          style={{ animationDuration: d as string, animationDirection: n % 2 ? "reverse" : "normal" }}
        >
          <span
            className="absolute left-1/2 top-0 -translate-x-1/2 rounded-full bg-current"
            style={{ width: size, height: size, opacity: o }}
          />
        </span>
      ))}
      <svg viewBox="0 0 112 112" className="absolute inset-0 size-full" fill="none">
        <path
          className="tp-tick"
          d="M30 58l18 18 34-38"
          stroke="currentColor"
          strokeWidth="10"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ animationDelay: "0.15s", strokeDasharray: 80, strokeDashoffset: 80 }}
        />
      </svg>
    </span>
  ) : null;
