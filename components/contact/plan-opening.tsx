"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { calm } from "@/components/contact/plan-feel";
import { SESSION_SHOTS } from "@/lib/leads/plan-frames";
import { ASKS } from "@/lib/leads/shoot-brief";

const LIST = ASKS.session.options;

/* The top of /contact with the planner on: the sessions as titles, the lit one's photo beside them. Pointing at a title, or
   reaching it by keyboard, shows its photo; a pick hands over to the form under it. */
export function Opening({
  session,
  price,
  onPick,
  onWrite,
}: {
  session?: string;
  price: (s: string) => string;
  onPick: (s: string) => void;
  onWrite: () => void;
}) {
  const [over, setOver] = React.useState(-1); // the title they point at
  const [hit, setHit] = React.useState(-1); // the one they picked, while the page moves on
  const [rest, setRest] = React.useState(false); // the other photos wait until the first one is in
  // a session changed in the form shows up here too
  const [seen, setSeen] = React.useState(session);
  if (seen !== session) {
    setSeen(session);
    setOver(-1);
  }
  const lit =
    over >= 0
      ? over
      : Math.max(
          0,
          LIST.findIndex((s) => s === session),
        );
  const faces = React.useRef<HTMLDivElement>(null);
  const wait = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const top = React.useRef(1);
  const was = React.useRef(lit);

  // The new photo fades in on top and settles. The ones under it stay whole, so nothing shows through however fast they move.
  React.useLayoutEffect(() => {
    if (was.current === lit) return;
    was.current = lit;
    const el = faces.current?.children[lit] as HTMLElement | undefined;
    if (!el?.animate) return;
    el.getAnimations().forEach((a) => a.cancel());
    el.style.zIndex = String(++top.current);
    const still = calm();
    el.animate({ opacity: [0, 1] }, { duration: still ? 200 : 380, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
    if (!still) el.animate({ scale: ["1.05", "1"] }, { duration: 1200, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
  }, [lit]);
  React.useEffect(() => {
    const go = () => setRest(true);
    if (document.readyState === "complete") go();
    else addEventListener("load", go, { once: true });
    return () => {
      removeEventListener("load", go);
      clearTimeout(wait.current);
    };
  }, []);

  const pick = (i: number) => {
    if (hit >= 0) return;
    clearTimeout(wait.current);
    setOver(i);
    const go = () => {
      setOver(-1);
      onPick(LIST[i]);
    };
    if (calm()) return go();
    setHit(i);
    wait.current = setTimeout(() => {
      go();
      wait.current = setTimeout(() => setHit(-1), 1000);
    }, 180);
  };

  return (
    <section className="pf-op">
      <div className="pf-list">
        <h1>Book a session</h1>
        <div
          className={hit >= 0 ? "pf-ti hit" : "pf-ti"}
          role="group"
          aria-label="Sessions"
          // once one is picked, looking at the others does not change which one it says
          onPointerLeave={() => session && hit < 0 && setOver(-1)}
          onBlur={(e) => session && hit < 0 && !e.currentTarget.contains(e.relatedTarget) && setOver(-1)}
        >
          {LIST.map((s, i) => (
            <button
              key={s}
              type="button"
              className={i === lit ? "lit" : undefined}
              aria-pressed={s === session}
              style={{ "--i": i } as React.CSSProperties}
              // a pointer only passing over a title on its way to another does not change the photo
              onPointerEnter={(e) => {
                if (e.pointerType === "touch" || hit >= 0) return;
                clearTimeout(wait.current);
                wait.current = setTimeout(() => setOver(i), 70);
              }}
              onPointerLeave={() => hit < 0 && clearTimeout(wait.current)}
              onFocus={() => hit < 0 && setOver(i)}
              onClick={() => pick(i)}
            >
              <b>{s}</b>
              <small>{price(s)}</small>
            </button>
          ))}
        </div>
        <p>
          <button type="button" className="pf-write" onClick={onWrite}>
            Just write to me
          </button>
          <Link className="pf-write" href="/contact/form">
            Start a commission
          </Link>
        </p>
      </div>
      <div className="pf-faces" ref={faces}>
        {LIST.map((s, i) => (
          <span key={s} className={i === lit ? "lit" : undefined} style={{ "--at": SESSION_SHOTS[s].at } as React.CSSProperties}>
            {i === lit || rest ? (
              <Image
                src={SESSION_SHOTS[s].src}
                alt=""
                fill
                sizes="(max-width: 1023px) 100vw, 44vw"
                loading="eager"
                fetchPriority={rest ? "low" : "high"}
              />
            ) : null}
          </span>
        ))}
      </div>
    </section>
  );
}
