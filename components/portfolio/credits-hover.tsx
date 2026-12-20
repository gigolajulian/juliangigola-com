"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { useCrHover } from "@/lib/flags/crhover";
import { useDevice } from "@/lib/device";

/* ── who that is ──────────────────────────────────────────────────
 * A credit on a project page is a name that takes the visitor to someone's
 * Instagram. Held for a beat it says who they are first: their face, the
 * handle set large, the role, and the way out under it. Brought back from
 * components/credit-card.tsx (removed in 3f976269), restyled for V4: a flat
 * plate one step lighter than the ground (no shadow, no goo), the One Clock
 * durations, and it opens beside the name it comes from.
 *
 * Behind `?crhover=1` (lib/flags/crhover.ts). Off, this returns the link
 * untouched and the page is as live. On, with a mouse, the card replaces the
 * avatar slide and the name-to-@handle swap (credits-hover.css), so the two
 * never fight. Touch keeps the always-on avatar and never sees the card.
 *
 * The card is the pointer's and the keyboard's, never a reader's: the name
 * it hangs from is the same link with the same words, so the card is hidden
 * from assistive technology and its link is out of the tab order. Escape,
 * a scroll or a resize shuts it.
 * ─────────────────────────────────────────────────────────────── */

const OPEN = 200; // the beat a name is held for (--ds-hover)
const GRACE = 120; // to cross from the name into the card (--ds-press)
const W = 280;
const GAP = 16;

type Person = { handle: string; name: string | null; role: string; avatar: string | null };
type Spot = { left: number; top: number; dir: "r" | "l" };

/* One card on the page at a time: opening one shuts the last, and with one open the next name opens at once. */
let shutLast: (() => void) | null = null;

export function CreditsHover({ children, ...who }: Person & { children: React.ReactElement<React.HTMLAttributes<HTMLElement>> }) {
  const flag = useCrHover();
  const fine = useDevice("fine");
  const el = React.useRef<HTMLSpanElement>(null);
  const timer = React.useRef(0);
  const [spot, setSpot] = React.useState<Spot | null>(null);
  const [open, setOpen] = React.useState(false);

  const shut = React.useCallback(() => {
    window.clearTimeout(timer.current);
    setOpen(false);
  }, []);
  const show = React.useCallback(() => {
    const a = el.current?.firstElementChild?.getBoundingClientRect();
    if (!a) return;
    if (shutLast && shutLast !== shut) shutLast();
    shutLast = shut;
    /* Never over another credit, so the next name stays in reach. In a list of rows (the `?ds` credits) it stands
       right of the widest name, or left of the list where the right has no room; in the two-column list, where each
       name ends its row, it stands left of the name, over the row's own role. */
    const dl = el.current?.closest("dl");
    if (dl) {
      const right = Math.max(...[...dl.querySelectorAll("a")].map((n) => n.getBoundingClientRect().right));
      const dir = right + GAP + W + 16 > window.innerWidth ? "l" : "r";
      const left = dir === "r" ? right + GAP : Math.max(16, dl.getBoundingClientRect().left - GAP - W);
      setSpot({ left, top: Math.max(16, Math.min(a.top - 16, window.innerHeight - 160)), dir });
    } else {
      const dir = a.left - GAP - W >= 16 ? "l" : "r";
      setSpot({
        left: dir === "l" ? a.left - GAP - W : a.right + GAP,
        top: Math.max(16, Math.min(a.top - 16, window.innerHeight - 160)),
        dir,
      });
    }
    setOpen(true);
  }, [shut]);
  const hold = (delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(show, delay);
  };
  const leave = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(shut, GRACE);
  };
  const stay = () => window.clearTimeout(timer.current);

  React.useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && shut();
    window.addEventListener("scroll", shut, { capture: true, passive: true });
    window.addEventListener("resize", shut);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("scroll", shut, { capture: true });
      window.removeEventListener("resize", shut);
      window.removeEventListener("keydown", key);
      if (shutLast === shut) shutLast = null;
    };
  }, [open, shut]);
  React.useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      if (shutLast === shut) shutLast = null;
    },
    [shut],
  );

  if (!flag || !fine) return children;
  return (
    <span
      ref={el}
      className="crh"
      onPointerEnter={(e) => e.pointerType === "mouse" && hold(shutLast ? 0 : OPEN)}
      onPointerLeave={leave}
      onFocus={(e) => e.target.matches(":focus-visible") && hold(OPEN)}
      onBlur={shut}
    >
      {children}
      {spot
        ? createPortal(
            <Card who={who} spot={spot} open={open} onEnter={stay} onLeave={leave} onGone={() => setSpot(null)} />,
            document.body,
          )
        : null}
    </span>
  );
}

function Card({
  who,
  spot,
  open,
  onEnter,
  onLeave,
  onGone,
}: {
  who: Person;
  spot: Spot;
  open: boolean;
  onEnter: () => void;
  onLeave: () => void;
  onGone: () => void;
}) {
  /* Mounted shut, then opened a frame later so the enter runs; unmounted once the leave has finished. */
  const [on, setOn] = React.useState(false);
  React.useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => setOn(true));
    return () => cancelAnimationFrame(id);
  }, [open]);
  const shown = open && on;
  // Shut before its first frame: no transition runs to say it is gone.
  React.useEffect(() => {
    if (!open && !on) onGone();
  }, [open, on, onGone]);
  return (
    <div
      aria-hidden
      className="crh-card"
      data-open={shown ? "" : undefined}
      data-dir={spot.dir}
      style={{ left: spot.left, top: spot.top, width: W }}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
      onTransitionEnd={(e) => !open && e.target === e.currentTarget && e.propertyName === "opacity" && onGone()}
    >
      {who.avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={who.avatar} alt="" width={56} height={56} draggable={false} className="crh-av" />
      ) : (
        <span className="crh-av">{(who.name ?? who.handle)[0]}</span>
      )}
      <div className="crh-txt">
        {who.name ? <p className="lbl">{who.name}</p> : null}
        <p className="lbl mute">{who.role}</p>
        <p className="crh-h" style={{ "--crh-len": who.handle.length + 1 } as React.CSSProperties}>
          @{who.handle}
        </p>
        <a href={`https://instagram.com/${who.handle}`} target="_blank" rel="noopener noreferrer" tabIndex={-1} className="lbl mute">
          Open on Instagram &#8599;
        </a>
      </div>
    </div>
  );
}
