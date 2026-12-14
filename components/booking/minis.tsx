"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookTimes } from "@/components/booking/book-times";
import { fromIso } from "@/components/booking/picker/parts";
import { FlowShell, type Shell } from "@/components/enquiry/flow";
import { PK_PHOTO } from "@/components/booking/pk-photo";
import { PageFoot } from "@/components/site/foot";
import { getJson } from "@/lib/http";

/* ── mini sessions on /book (review A4) ─────────────────────────────
 * A dated card per mini from GET /api/minis (JG - BACKEND, #2165): 20-minute
 * slots on one day, paid in full. The list ships empty, and an empty list,
 * a failed fetch or no route at all draws nothing. "Pick a time" opens
 * /book?mini=<slug>: the same stepper as a session, its times from
 * /api/slots?slug=<mini>, paid through /api/deposit at the full price.
 * ─────────────────────────────────────────────────────────────────── */

/** One mini as /api/minis answers it (mirrors `MiniAnswer`, lib/booking/slots.ts on BACKEND's branch). */
export type Mini = {
  slug: string;
  title: string;
  /** "2027-02-14", Pacific. */
  day: string;
  look: string;
  place: string;
  /** Dollars, paid in full. */
  price: number;
  /** Minutes. */
  length: number;
  left: number;
  total: number;
};

/** The Portraits card's photo and crop on /book, for the mini card and its stepper: the API carries no photo yet. */
const [PHOTO, AT] = PK_PHOTO.portraits!;
/** Julian's mini refund policy, 2026-12-14 (BACKEND #2182). */
export const MINI_TERMS = "Cancel 7 or more days ahead and I refund it in full. Inside 7 days there is no refund, but you can move once or send someone in your place.";
const paidLine = (m: Mini) => `$${m.price}, paid in full`;
/** "Sat, Feb 14": the day read as a date on the visitor's own calendar, never shifted by a zone. */
export const miniDay = (day: string) => fromIso(day).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

/** The minis on sale, [] until they come and on any failure; null while asking. */
export function useMinis() {
  const [minis, setMinis] = React.useState<Mini[] | null>(null);
  React.useEffect(() => {
    let gone = false;
    getJson<{ minis?: Mini[] }>("/api/minis")
      .then((r) => (r.ok && Array.isArray(r.data?.minis) ? r.data.minis : []))
      .catch(() => [])
      .then((l) => !gone && setMinis(l));
    return () => {
      gone = true;
    };
  }, []);
  return minis;
}

/** /book's mini cards, above the session cards; nothing at all while there are none. */
export function MiniCards() {
  const minis = useMinis();
  if (!minis?.length) return null;
  return (
    <section className="mn" aria-label="Mini sessions">
      {minis.map((m) => (
        <article className="mn-c" key={m.slug}>
          <div className="mn-ph">
            <Image src={PHOTO} alt="" fill sizes="45vw" style={{ objectPosition: AT }} />
          </div>
          <div className="mn-tx">
            <p className="lbl mn-when">
              {miniDay(m.day)}
              {m.left > 0 ? (
                <>
                  {" "}
                  · {m.left}
                  <span className="mn-of"> of {m.total}</span> times left
                </>
              ) : null}
            </p>
            <h2>{m.title}</h2>
            <p className="mn-look">
              {m.look} {m.place}
            </p>
            <p className="mn-terms">{MINI_TERMS}</p>
            <div className="mn-go">
              <span className="lbl">{paidLine(m)}</span>
              {m.left > 0 ? (
                <Link className="btn fill" href={`/book?mini=${encodeURIComponent(m.slug)}`} aria-label={`Pick a time for ${m.title}`}>
                  Pick a time
                </Link>
              ) : (
                <button type="button" className="btn" disabled aria-label={`${m.title} is full`}>
                  Full
                </button>
              )}
            </div>
          </div>
        </article>
      ))}
    </section>
  );
}

const LEAD = { name: "Session", href: "/book" };

/** /book?mini=<slug>: the mini's stepper, once /api/minis names it with a time left; back to /book when it does not. */
export function MiniBook({ slug }: { slug: string }) {
  const minis = useMinis();
  const router = useRouter();
  const m = minis?.find((x) => x.slug === slug && x.left > 0);
  React.useEffect(() => {
    if (minis && !m) router.replace("/book");
  }, [minis, m, router]);
  const shell: Shell | null = m
    ? (p) => (
        <FlowShell
          {...p}
          h1
          lead={LEAD}
          sum={[["Session", paidLine(m)], ...p.sum]}
          photo={{ d: PHOTO, l: PHOTO, at: { d: AT, l: AT } }}
          name={m.title}
          over
          includes={p.at === 1 ? [`${miniDay(m.day)}, ${m.length} minutes`, m.look, paidLine(m)] : undefined}
        />
      )
    : null;
  return (
    <div className="v3 contents">
      <section className="v3page bk" id="p-flow">
        {m && shell ? (
          <BookTimes
            path={`juliangigola/${m.slug}`}
            title={`Pick a time for ${m.title}`}
            skin={{ shell, name: m.title, from: m.price }}
            full={{ price: m.price, place: m.place }}
          />
        ) : null}
      </section>
      <PageFoot bare />
    </div>
  );
}
