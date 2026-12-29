"use client";

/* ── clear them one by one ────────────────────────────────────────
 * One person fills the screen, the next is behind them, and Reply, Tomorrow or Done brings the next one up. The list and what
 * each press does are Today's (color-today.tsx); this is how it looks, moves and takes keys. Nothing is sent but by the Send
 * button under the whole reply: no swipe and no key sends.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Button } from "@astryxdesign/core/Button";
import { Kbd } from "@astryxdesign/core/Kbd";
import { firstOf, nameOf, Person, startOf, type Told } from "@/components/leads/person";
import { calm, useSwipeOff } from "@/components/leads/swipe-off";
import { SnoozeMenu, untilReply, type SnoozeFor } from "@/components/leads/triage";
import type { Waiting } from "@/components/leads/waiting";
import { now } from "@/lib/leads/lead-desk";
import { leadKey, typingIn } from "@/lib/leads/lead-keys";
import { listStage, type LeadSummary } from "@/lib/leads/leads";
import { leadColor, stageColor } from "@/lib/leads/stage-color";

const EASE = "cubic-bezier(.22,1,.36,1)";
const BACK = "translateY(42px) scale(.95)";

/** Keys and what they do; the last of each is the word. */
export const Hints = ({ of }: { of: string[][] }) => (
  <div className="jgt-keys">
    {of.map((k) => (
      <span key={k.at(-1)}>
        {k.slice(0, -1).map((x) => (
          <Kbd key={x} keys={x} />
        ))}
        {k.at(-1)}
      </span>
    ))}
  </div>
);
export const Tick = ({ open }: { open?: boolean }) => (
  <svg aria-hidden viewBox="0 0 24 24" className="jgt-tick">
    <path d={open ? "M12 5a7 7 0 100 14 7 7 0 000-14" : "M5 12.5l4.5 4.5L19 7.5"} />
  </svg>
);

const hue = (t: Told) => (t.row.late ? leadColor(t.row.l, now(), true) : stageColor(listStage(t.row.l)));

function Card({ t, w, phone, off, id }: { t: Told; w: Waiting; phone: boolean; off: (side: 1 | -1) => boolean; id: string }) {
  const box = useSwipeOff<HTMLElement>(w.write !== t.row.l.id, off, 1 / 90);
  return (
    <article ref={box} className="jgt-card" data-phone={phone ? "" : undefined} style={{ "--s": hue(t) } as React.CSSProperties}>
      <Person t={t} w={w} card id={id} />
      <span aria-hidden className="jgt-chip" />
    </article>
  );
}

export function ClearView({
  t,
  next,
  left,
  w,
  phone,
  said,
  done,
  snooze,
  undo,
  move,
  send,
  open,
}: {
  t?: Told;
  next?: Told;
  left: number;
  w: Waiting;
  phone: boolean;
  /** What the last press did, in words. */
  said?: React.ReactNode;
  /** Each says whether they left the list. */
  done: (id: string) => boolean;
  snooze: (id: string, how: SnoozeFor) => boolean;
  undo: () => string | undefined;
  move: (by: 1 | -1) => boolean;
  send: (text: string) => void;
  open: (l: LeadSummary) => void;
}) {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const air = React.useRef<HTMLDivElement>(null);
  const top = () => dialog.current?.querySelector<HTMLElement>(".jgt-stage>article");
  const label = React.useId();
  const id = t?.row.l.id;
  // The snooze menu is one person's: another on screen closes it.
  const [menuOn, setMenuOn] = React.useState<string | null>(null);
  if (menuOn && menuOn !== id) setMenuOn(null);
  const menu = !!id && menuOn === id;
  const setMenu = (on: boolean) => setMenuOn(on ? (id ?? null) : null);
  const writing = !!id && w.write === id;
  const text = writing ? startOf(t, w.texts) : "";

  React.useLayoutEffect(() => {
    const d = dialog.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);

  // How the card on top got there, and which side each one left by.
  const came = React.useRef<"go" | "undo" | 1 | -1 | null>(null);
  const sides = React.useRef(new Map<string, 1 | -1>());
  // The list changed on its own under a key he was about to press: that key does nothing.
  const swapped = React.useRef(-Infinity);
  const was = React.useRef(id);
  React.useLayoutEffect(() => {
    if (was.current === id) return;
    was.current = id;
    const how = came.current;
    came.current = null;
    if (how === null) swapped.current = performance.now();
    const el = top();
    if (!id || !el?.animate) return;
    const wide = el.clientWidth + 60;
    const side = sides.current.get(id) ?? -1;
    if (calm() || how === null) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: "ease-out" });
    else if (how === "go") el.animate([{ transform: BACK }, { transform: "none" }], { duration: 280, easing: EASE });
    else if (how === "undo") el.animate([{ transform: `translateX(${side * wide}px) rotate(${side * 4}deg)` }, { transform: "none" }], { duration: 300, easing: EASE });
    else el.animate([{ opacity: 0, transform: `translateY(${how * 14}px)` }, { opacity: 1, transform: "none" }], { duration: 180, easing: EASE });
  }, [id]);

  /** The card that left, drawn on its way out. The real one is already the next person's. */
  const toss = (side: 1 | -1) => {
    came.current = "go";
    sides.current.set(id!, side);
    const el = top();
    if (!el?.animate || calm()) return true;
    const copy = el.cloneNode(true) as HTMLElement;
    copy.inert = true;
    copy.ariaHidden = "true";
    for (const x of copy.querySelectorAll("[id]")) x.removeAttribute("id");
    const x = Number(el.style.getPropertyValue("--d")) || 0;
    air.current?.append(copy);
    copy.animate(
      [
        { transform: `translateX(${x}px) rotate(${x / 90}deg)`, opacity: 1 },
        { transform: `translateX(${side * (el.clientWidth + 60)}px) rotate(${side * 4}deg)`, opacity: 0 },
      ],
      { duration: 300, easing: EASE, fill: "forwards" },
    );
    setTimeout(() => copy.remove(), 300);
    return true;
  };
  const off = (how: "done" | SnoozeFor) => {
    setMenu(false);
    if (!id) return false;
    return how === "done" ? done(id) && toss(-1) : snooze(id, how) && toss(1);
  };
  const back = () => {
    came.current = "undo";
    if (!undo()) came.current = null;
  };
  const step = (by: 1 | -1) => {
    came.current = by;
    if (!move(by)) came.current = null;
  };
  const reply = () => t && (t.act.writes ? w.setWrite(id!) : open(t.row.l));

  // The box takes the caret on a computer; a phone's keyboard would cover the message, so there he taps it.
  // Send never takes the focus on its own.
  const none = !left;
  const turned = React.useRef({ writing, at: -Infinity });
  React.useEffect(() => {
    const d = dialog.current!;
    const box = d.querySelector("textarea");
    if (box && !phone) {
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    } else d.querySelector<HTMLElement>(writing ? "footer button" : "[data-main] button")?.focus({ preventScroll: true });
  }, [writing, phone, none]);
  // Send stands where Reply was and Done where Back was: the second press of a double click is not one of its own.
  React.useLayoutEffect(() => {
    if (turned.current.writing !== writing) turned.current = { writing, at: performance.now() };
  }, [writing]);
  const meant = () => performance.now() - turned.current.at > 500;

  const keys = (e: React.KeyboardEvent) => {
    const k = leadKey(e.nativeEvent, typingIn(e.target), menu, true);
    if (e.nativeEvent.isComposing || writing) return;
    if (menu) {
      if (k?.do === "snoozeFor") off(k.days);
      else if (k?.do === "reply" && t && untilReply(t.row.l)) off("reply");
      else if (k?.do === "snooze" && !e.repeat) setMenu(false);
      else return;
    } else if (k?.do === "move") step(k.by);
    else if (e.repeat) return;
    else if (k?.do === "undo") back();
    else if (!t) return;
    else if (k?.do === "done" || (k?.do === "snooze" && e.key.toLowerCase() === "h")) {
      if (performance.now() - swapped.current < 600) return;
      if (k.do === "done") off("done");
      else setMenu(true);
    } else if (e.key === "Enter" && !(e.target as Element).closest("button")) reply();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <dialog
      ref={dialog}
      className="jgt-one"
      aria-labelledby={t ? label : undefined}
      aria-label={t ? undefined : "Everyone is answered"}
      onKeyDownCapture={keys}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        if (writing) w.setWrite(null);
        else w.setOpen(false);
      }}
    >
      <header>
        <Button label="Today" variant="ghost" onClick={() => w.setOpen(false)} />
        <p>
          <span key={left} className="jgt-n">
            {left || "None"}
          </span>{" "}
          left
        </p>
        <Button label="Undo" variant="secondary" onClick={back} />
        <div role="status">{said}</div>
      </header>
      {t ? (
        <div className="jgt-stage">
          {next && !writing ? (
            <div className="jgt-card" data-back="" inert key={`next ${next.row.l.id}`} style={{ "--s": hue(next) } as React.CSSProperties}>
              <Person t={next} w={w} card />
              <p>Next: {nameOf(next.row.l)}</p>
            </div>
          ) : null}
          <Card key={id} t={t} w={w} phone={phone} id={label} off={(side) => off(side > 0 ? 1 : "done")} />
          <div ref={air} />
        </div>
      ) : (
        <div className="jgt-all">
          <h2>You have answered everyone</h2>
          <p>{w.tally ? `${w.tally}.` : "New mail shows up on Today."}</p>
          <div data-main="">
            <Button label="Back to Today" variant="primary" size="lg" onClick={() => w.setOpen(false)} />
          </div>
        </div>
      )}
      {t ? (
        <footer data-write={writing ? "" : undefined}>
          {writing ? (
            <div key="write">
              <Button label="Back" variant="secondary" size="lg" onClick={() => w.setWrite(null)} />
              <div data-main="">
                <Button
                  label={`Send to ${firstOf(t.row.l)}`}
                  variant="primary"
                  size="lg"
                  isDisabled={!text.trim()}
                  onClick={() => {
                    if (!meant()) return;
                    toss(-1);
                    send(text.trim());
                  }}
                />
              </div>
            </div>
          ) : (
            <div key="card">
              <Button label="Done" variant="secondary" size="lg" onClick={() => meant() && off("done")} />
              <div data-main="">
                <Button label={t.act.label} variant="primary" size="lg" onClick={reply} />
              </div>
              <div className="jgt-later">
                {menu ? <SnoozeMenu l={t.row.l} pick={off} close={() => setMenu(false)} /> : null}
                <Button label="Tomorrow" variant="secondary" size="lg" onClick={() => off(1)} />
              </div>
            </div>
          )}
          {phone ? null : writing ? (
            <Hints of={[["escape", "Back to the card"]]} />
          ) : (
            <Hints
              of={[
                ["j", "k", "Next, back"],
                ["e", "Done"],
                ["h", "Snooze"],
                ["z", "Undo"],
              ]}
            />
          )}
        </footer>
      ) : null}
    </dialog>
  );
}

const V2 = "light-dark(rgb(0 0 0/.12),rgb(255 255 255/.14))";
const F = "var(--font-family-body)";
export const TODAY_CSS = `
.jgt-go{display:flex;align-items:center}
.jgt{display:grid;grid-template-columns:minmax(280px,384px) minmax(0,1fr);margin-bottom:26px;font:400 14px/1.5 ${F};font-variant-numeric:tabular-nums}
.jgt-rule{grid-column:1/-1;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px 20px;padding:14px 18px 13px;border-bottom:1px solid var(--veil);color:var(--soft)}.jgt-rule p{margin:0;max-width:none;color:inherit}
.jgt-keys{display:flex;flex-wrap:wrap;gap:4px 14px;font:400 13px/1.5 ${F};color:var(--soft)}.jgt-keys span{display:inline-flex;gap:5px;align-items:center}
.jgt-who{min-width:0;padding:6px 10px 12px;border-right:1px solid var(--veil)}.jgt-who ul{margin:0;padding:0;list-style:none}
.jgt-gh{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:0 8px;align-items:center;width:100%;min-height:44px;margin:0;padding:8px 10px 2px;border:0;border-radius:12px;background:none;color:var(--color-text-primary);font:500 14px/1.4 ${F};letter-spacing:0!important;text-align:start}.jgt-gh b{font-weight:500}.jgt-gh small{grid-row:2;font:400 13px/1.4 ${F};color:var(--soft)}.jgt-gh .jgt-n{grid-column:2;grid-row:1/3;font-weight:400;font-size:13px;color:var(--soft)}
h2.jgt-gh .jgt-n{grid-row:1}
button.jgt-gh{min-height:56px;padding:6px 10px;cursor:pointer}button.jgt-gh:hover{background:var(--veil)}.jgt-gh svg{grid-column:3;grid-row:1/3;width:16px;height:16px;fill:none;stroke:var(--soft);stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}.jgt-gh[aria-expanded=true] svg{rotate:180deg}
.jgt-row{display:grid;grid-template-rows:1fr}.jgt-row>div{position:relative;min-width:0;min-height:0;overflow:hidden}
.jgt-row button{display:grid;grid-template-columns:32px minmax(0,1fr) auto;gap:0 11px;align-items:center;width:100%;min-height:58px;padding:7px 10px;border:0;border-radius:12px;background:none;color:var(--color-text-primary);font:400 14px/1.45 ${F};letter-spacing:0;text-align:start;cursor:pointer}
.jgt-row button:hover{background:var(--veil)}.jgt-row button[aria-pressed=true]{background:${V2}}
:is(.jgt-row button,.jgt-gh):focus-visible{outline:2px solid var(--color-accent);outline-offset:-2px}
.jgt-row :is(b,small){display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.jgt-row b{font-weight:500}.jgt-row :is(small,em){font-size:13px;color:var(--soft)}.jgt-row em{align-self:start;padding-top:2px;font-style:normal}.jgt-row i{display:none}:is(.jgt-row small,.jgt-top p)[data-late]{color:var(--red)}
.jgt-av{position:relative;width:32px;height:32px}.jgt .jgt-av .jgc-av,.jgt-top .jgc-av{display:block;flex:none;width:100%;height:100%}
.jgt-tick{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.jgt-av .jgt-tick{position:absolute;inset:0;width:100%;height:100%;padding:8px;border-radius:50%;background:var(--color-text-primary);color:light-dark(#fff,#111);opacity:0}[data-gone] .jgt-av .jgt-tick{opacity:1}
.jgt-n{display:inline-block}
.jgt-pane{position:sticky;top:0;align-self:start;display:flex;flex-direction:column;min-width:0;min-height:480px;padding:20px 22px}
.jgt-p{font:400 14px/1.5 ${F};color:var(--color-text-primary);min-width:0}.jgt-p :is(h2,h3,p,blockquote,dl,dd){margin:0}
.jgt-top{display:flex;gap:12px;align-items:flex-start}.jgt-top>div{min-width:0}.jgt-top .jgc-av{width:40px;height:40px}.jgt-top h2{font:500 22px/1.25 ${F};letter-spacing:-.015em!important;overflow-wrap:anywhere}.jgt-top p{color:var(--soft)}
.jgt-sec{margin-top:18px}.jgt-sec h3{margin-bottom:5px;font:400 14px/1.4 ${F}!important;letter-spacing:0!important;color:var(--soft)}
.jgt-sec blockquote{max-width:62ch;font-size:17px;line-height:1.5;white-space:pre-line;overflow-wrap:anywhere}.jgt-pane blockquote{display:-webkit-box;-webkit-line-clamp:7;-webkit-box-orient:vertical;overflow:hidden}
.jgt-fit{display:flex;flex-wrap:wrap;gap:6px 26px;margin-top:16px!important;font-size:16px}.jgt-fit dt{font-size:13px;color:var(--soft)}
.jgt-dr{max-width:66ch;white-space:pre-line;overflow-wrap:anywhere}.jgt-dr[data-none]{color:var(--soft)}.jgt-dr mark{border-radius:4px;padding:0 2px;color:inherit;background:color-mix(in oklch,var(--color-border-warning) 26%,transparent)}.jgt-dr button{margin-top:10px}.jgt-pane .jgt-dr:not([data-none]){display:-webkit-box;-webkit-line-clamp:8;-webkit-box-orient:vertical;overflow:hidden}
.jgt-note{margin-top:8px!important;color:var(--soft)}
.jgt-act button{min-height:44px}.jgt-act{display:flex;flex-wrap:wrap;gap:8px;margin-top:auto;padding-top:22px}.jgt-end{margin-left:auto}.jgt-later{position:relative;display:inline-flex}
.jgt-zero{padding:44px 22px;margin-bottom:26px;text-align:center;font:400 14px/1.5 ${F}}.jgt-zero h2{margin:0;font:500 22px/1.3 ${F}}.jgt-zero p{margin:5px 0 0;text-align:center;color:var(--soft)}
.jgt-facts{padding:16px 18px;font:400 14px/1.5 ${F}}.jgt-facts h3{margin:0 0 4px;font:500 18px/1.3 ${F}}.jgt-facts ul{margin:0;padding:0;list-style:none}.jgt-facts li{display:flex;align-items:center;gap:11px;min-height:40px}.jgt-facts li[data-ok] svg{color:var(--soft)}.jgt-facts li span{margin-left:auto;color:var(--soft);text-align:right}
.jgt-one{position:fixed;inset:0;width:100%;max-width:none;height:100dvh;max-height:none;margin:0;border:0;padding:14px 20px 18px;color:var(--color-text-primary);font:400 14px/1.5 ${F};font-variant-numeric:tabular-nums;overflow:hidden;background:linear-gradient(255deg,oklch(from var(--c) var(--a1) calc(c*var(--gc)) h),oklch(from var(--c) var(--a2) calc(c*.7*var(--gc)) calc(h + 18)) 42%,transparent 88%) 0 0/100% 820px no-repeat,var(--ground)}
.jgt-one[open]{display:grid;grid-template-rows:auto minmax(0,1fr) auto;gap:12px}.jgt-one::backdrop{background:var(--ground,#0b0b0c)}
.jgt-one:before{content:"";position:absolute;inset:0 0 auto;height:820px;pointer-events:none;background:linear-gradient(transparent 25%,var(--ground) 97%)}.jgt-one>*{position:relative}
.jgt-one>header{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:6px 10px;width:100%;max-width:1040px;margin:auto}.jgt-one>header button{min-height:44px}.jgt-one>header>:first-child{justify-self:start}.jgt-one>header>:nth-child(3){justify-self:end}.jgt-one>header p{margin:0;font-size:22px;font-weight:500;letter-spacing:-.015em}.jgt-one [role=status]:not(.jgt-dr){grid-column:1/-1;min-height:21px;text-align:center;overflow-wrap:anywhere}
.jgt-stage{width:100%;max-width:1040px;height:100%;max-height:560px;margin:auto}
.jgt-card{position:absolute;inset:0 0 44px;z-index:1;border-radius:20px;overflow:hidden;background:linear-gradient(215deg,oklch(from var(--s) var(--s1) calc(c*var(--sc)) h),var(--face) 62%);box-shadow:0 18px 40px -22px rgb(0 0 0/.7);transform-origin:50% 100%;touch-action:pan-y}
.jgt-card>.jgt-p{height:100%;overflow-y:auto;touch-action:pan-y;padding:24px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.08fr);gap:0 34px;scrollbar-width:thin;scrollbar-color:var(--veil) transparent}.jgt-card>.jgt-p>.jgt-sec{display:flex;flex-direction:column}
.jgt-card .jgt-dr,.jgt-card textarea{flex:1 0 auto;width:100%;max-width:none;padding:14px 16px;border-radius:14px;background:var(--veil);font-size:15px}.jgt-card textarea{flex:1;min-height:220px;border:0;color:inherit;font:400 16px/1.5 ${F};resize:none;caret-color:var(--color-accent)}.jgt-card textarea:focus-visible{outline:2px solid var(--color-accent);outline-offset:0}
.jgt-card .jgt-dr[data-none]{display:grid;place-content:center;justify-items:center;text-align:center}
.jgt-card[data-back]{z-index:0;transform:${BACK}}.jgt-card[data-back]>.jgt-p{opacity:.28}.jgt-card[data-back]>p{position:absolute;inset:auto 0 0;height:42px;margin:0;padding:0 24px;line-height:42px;text-align:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:var(--face)}
.jgt-stage>:last-child .jgt-card{z-index:3}
.jgt-chip{position:absolute;bottom:18px;padding:8px 14px;border-radius:12px;font-weight:500;background:var(--face);opacity:0;pointer-events:none}[data-side=later]>.jgt-chip{left:18px;opacity:1}[data-side=done]>.jgt-chip{right:18px;opacity:1}[data-side=later]>.jgt-chip:before{content:"Tomorrow"}[data-side=done]>.jgt-chip:before{content:"Done"}[data-go]>.jgt-chip{background:var(--color-text-primary);color:light-dark(#fff,#111)}
.jgt-one>footer{display:grid;gap:12px;justify-items:center}.jgt-one>footer>div:first-child{display:flex;gap:10px}.jgt-one>footer button{min-height:50px}.jgt-one>footer [data-main] button{min-width:190px}
.jgt-all{display:grid;place-content:center;justify-items:center;gap:6px;text-align:center}.jgt-all h2{margin:0;font:500 34px/1.2 ${F};letter-spacing:-.02em}.jgt-all button{min-height:44px}.jgt-all p{margin:0 0 14px;font-size:16px;color:var(--soft)}
@media (max-width:760px){
.jgt-go{order:3;flex-basis:100%;margin-top:12px}.jgt-go button{width:100%;min-height:52px}
.jgt{display:block}.jgt-rule{padding:14px 14px 12px}.jgt-who{border:0;padding:4px 4px 8px}
.jgt-row button{align-items:start;padding:11px 10px;touch-action:pan-y;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}.jgt-row button[aria-pressed=true]{background:none}.jgt-row b{font-size:16px}.jgt-row small{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;white-space:normal;font-size:14px}.jgt-row i{display:block;margin-top:3px;font-size:13px;font-style:normal}
.jgt-row>div:has([data-side=later]):before,.jgt-row>div:has([data-side=done]):before{position:absolute;inset:3px 0;display:flex;align-items:center;padding:0 16px;border-radius:12px;background:var(--veil);font-weight:500}.jgt-row>div:has([data-side=later]):before{content:"Tomorrow"}.jgt-row>div:has([data-side=done]):before{content:"Done";justify-content:flex-end}.jgt-row>div:has([data-go]):before{background:var(--color-text-primary);color:light-dark(#fff,#111)}.jgt-row button:is([data-side=later],[data-side=done]){background:var(--face);position:relative}
.jgt-one{padding:calc(8px + env(safe-area-inset-top)) 14px calc(16px + env(safe-area-inset-bottom))}.jgt-one[open]{gap:8px}.jgt-stage{max-height:none}
.jgt-card>.jgt-p{display:flex;flex-direction:column;padding:18px}.jgt-card>.jgt-p>.jgt-sec{flex:1 0 auto}.jgt-card .jgt-dr{flex:none}.jgt-card .jgt-dr[data-none]{min-height:92px}.jgt-card{user-select:none;-webkit-user-select:none}.jgt-card textarea{min-height:240px;user-select:text;-webkit-user-select:text}
.jgt-p[data-write] .jgt-asked blockquote{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:14px;color:var(--soft)}.jgt-p[data-write] .jgt-fit{display:none}
.jgt-one>footer{justify-items:stretch}.jgt-one>footer>div:first-child{display:grid;grid-template-columns:1fr 1.35fr 1fr}.jgt-one>footer[data-write]>div:first-child{grid-template-columns:auto 1fr}.jgt-one>footer :is(button,[data-main],.jgt-later){width:100%;min-width:0!important}.jgt-one>footer[data-write]>div:first-child>button{width:auto}.jgt-one>footer button{min-height:54px;padding-inline:8px}}
@media (prefers-reduced-motion:no-preference){
.jgt-row button,.jgt-gh{transition:background-color .16s}.jgt-gh svg{transition:rotate .2s ${EASE}}.jgt-av .jgt-tick{transition:opacity .09s}
.jgt-row[data-gone]{animation:jgt-shut .26s ${EASE} .13s forwards}@keyframes jgt-shut{to{grid-template-rows:0fr;opacity:0}}
.jgt-n{animation:jgt-n .2s ${EASE}}@keyframes jgt-n{from{opacity:0;translate:0 40%}}
.jgt-pane{animation:jgt-in .14s ease-out}.jgt-one[open]{animation:jgt-open .2s ${EASE}}@keyframes jgt-in{from{opacity:0}}@keyframes jgt-open{from{opacity:0;scale:.985}}}
@media (prefers-reduced-motion:reduce){.jgt-row[data-gone]{display:none}}
`;
