"use client";

import Link from "next/link";
import { Duo } from "@/components/site/duo";
import { DOORS } from "@/lib/photos";
import { INDEX_ORDER, SESSIONS } from "@/lib/booking/catalog";
import { Icon } from "@/components/site/icon";

/** The two ways in, commissions and sessions: closes the home page and the booking pages.
    `photos`: one frame per door in both themes, where a page picks its own (San Jose).
    `oneButton`: the Book door shows one button in place of the session list, where the page already lists them (San Jose). */
export function Doors({ photos, oneButton }: { photos?: { commissions: string; book: string }; oneButton?: boolean } = {}) {
  return (
    <div className="doors">
      <div className="door">
        <Duo
          dark={photos?.commissions ?? DOORS.commissions.d}
          light={photos?.commissions ?? DOORS.commissions.l}
          alt=""
          sizes="(max-width: 800px) 100vw, 50vw"
        />
        <span className="lbl mute">For art directors and artists</span>
        <h3>Have something in mind?</h3>
        <p>Campaigns, editorial, cover art, and press kits. Tell me what you have in mind and I’ll reply with an approach and a quote.</p>
        <div>
          <Link className="btn fill" href="/contact/form">
            Inquire
          </Link>
        </div>
      </div>
      <div className="door">
        <Duo dark={photos?.book ?? DOORS.book.d} light={photos?.book ?? DOORS.book.l} alt="" sizes="(max-width: 800px) 100vw, 50vw" />
        <span className="lbl mute">For private clients</span>
        <h3>Book a session</h3>
        {oneButton ? (
          <div>
            <Link className="btn fill" href="/book">
              See the sessions
            </Link>
          </div>
        ) : (
          <ul className="lbl">
            {INDEX_ORDER.map((slug) => (
              <li key={slug}>
                <Link href={`/book/${slug}`}>
                  {SESSIONS[slug].name}
                  <span aria-hidden>
                    <Icon name="right" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
