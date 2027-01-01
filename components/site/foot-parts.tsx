"use client";

import * as React from "react";
import { useLocalTime } from "@/lib/local-time";
import { GOOGLE_REVIEW } from "@/lib/reviews";

/* What the home footer (home/foot.tsx) and the inner pages' footer (site/foot.tsx) say alike, drawn with each one's
   own classes. */

/** The Reach column: email, Instagram, a Google review, where I am. `based`: the class on the Based label. */
export function FootReach({ based }: { based: string }) {
  return (
    <div>
      <p className="mute">Reach</p>
      <p>
        <a href="mailto:hello@juliangigola.com">
          <span className="dk">hello@juliangigola.com</span>
          <span className="po">Email me</span>
        </a>
      </p>
      <p>
        <a href="https://instagram.com/juliangigola" rel="noopener">
          <span className="dk">Instagram&nbsp;</span>@juliangigola
        </a>
      </p>
      <p>
        <a href={GOOGLE_REVIEW} rel="noopener">
          Leave a review
        </a>
      </p>
      <p className={`mute ${based}`}>Based</p>
      <p>
        <span className="dk">San Francisco Bay Area</span>
        <span className="po">SF Bay Area</span>
      </p>
    </div>
  );
}

/** The last line: the year, San Jose's time, then `children` (Legal, as each footer links it). */
export function FootLast({ line, time: at, children }: { line: string; time: string; children: React.ReactNode }) {
  const time = useLocalTime();
  return (
    <div className={`${line} lbl mute`}>
      {/* the server's year can be ahead of the visitor's on New Year's Eve */}
      <span suppressHydrationWarning>&copy; {new Date().getFullYear()} Julian Gigola</span>
      {time ? (
        <span className={at}>
          <span className="dk">San Jose </span>
          <span className="t">{time}</span>
        </span>
      ) : null}
      {children}
    </div>
  );
}
