"use client";

import * as React from "react";
import type { Item, Kind } from "@/components/leads/desk-calendar/model";
import { span, tm } from "@/components/leads/desk-calendar/model";

const Svg = ({ children }: { children: React.ReactNode }) => (
  <svg className="dkc-i" viewBox="0 0 24 24" aria-hidden="true">
    {children}
  </svg>
);
export const Prev = () => (
  <Svg>
    <path d="M15 5l-7 7 7 7" />
  </Svg>
);
export const NextGlyph = () => (
  <Svg>
    <path d="M9 5l7 7-7 7" />
  </Svg>
);
export const Close = () => (
  <Svg>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);
export const Info = () => (
  <Svg>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 11v5M12 8v.01" />
  </Svg>
);
export const Plus = () => (
  <Svg>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);

/** Four kinds, each its own shape, icon and word, so none of them rests on color. */
export const KIND: Record<Kind, { word: string; key: string; icon: React.ReactNode }> = {
  shoot: {
    word: "Shoot",
    key: "Shoot, booked",
    icon: (
      <Svg>
        <path d="M4 8h4l1.500-2h5L16 8h4v11H4z" />
        <circle cx="12" cy="13" r="3" />
      </Svg>
    ),
  },
  call: {
    word: "Call",
    key: "Call",
    icon: (
      <Svg>
        <path d="M5 4h4l1.500 4.500-2.200 1.500a11 11 0 0 0 5.700 5.700l1.500-2.200L20 15v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1z" />
      </Svg>
    ),
  },
  block: {
    word: "Blocked",
    key: "Blocked by you",
    icon: (
      <Svg>
        <circle cx="12" cy="12" r="8" />
        <path d="M6.500 6.500l11 11" />
      </Svg>
    ),
  },
  other: {
    word: "Read only",
    key: "Read only, not from this page",
    icon: (
      <Svg>
        <rect x="6" y="11" width="12" height="9" rx="2" />
        <path d="M8.500 11V8a3.500 3.500 0 0 1 7 0v3" />
      </Svg>
    ),
  },
};

/** What a screen reader hears for one thing on the calendar. */
/** A shoot date with no hour is not a shoot that takes the day. */
export const whole = (i: Item) => (i.kind === "shoot" ? "no time set" : "all day");
export const spoken = (i: Item) =>
  [`${KIND[i.kind].word}: ${i.title}`, i.sub, i.allDay ? whole(i) : span(i.s, i.e)].filter(Boolean).join(", ");

/** One line of the side list. */
export function Row({ item, when, open }: { item: Item; when?: string; open: (i: Item) => void }) {
  return (
    <button type="button" className="dkc-row" onClick={() => open(item)}>
      {KIND[item.kind].icon}
      <b>{item.title}</b>
      <span className="dkc-m">{when ?? (item.allDay ? whole(item).replace(/^./, (c) => c.toUpperCase()) : tm(item.s))}</span>
      <small>{[KIND[item.kind].word, item.sub].filter(Boolean).join(", ")}</small>
    </button>
  );
}

/** What the shapes mean, and the ways to work the grid. */
export function Legend({ touch }: { touch: boolean }) {
  return (
    <div className="dkc-key">
      <h3>What the shapes mean</h3>
      {(Object.keys(KIND) as Kind[]).map((k) => (
        <span key={k}>
          <i className={`dkc-sw dkc-k-${k}`} />
          {KIND[k].key}
        </span>
      ))}
      <span>
        <i className="dkc-sw dkc-sw-tv" />
        Travel hour around a shoot
      </span>
      <p>
        {touch
          ? "Tap an empty hour to block it, or hold and drag for longer. Hold a block to move it."
          : "Click an empty hour to block it, or drag for longer. Drag a block to move it, or its lower edge to change its length. Keys: arrows and Enter on the grid, M to move a block, Z to undo, D and W for the view, T for today, N to block time."}
      </p>
    </div>
  );
}
