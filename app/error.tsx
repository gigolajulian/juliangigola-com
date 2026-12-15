"use client";

import Link from "next/link";

/* A page that threw while rendering used to show Next's generic error. This
   keeps the site's own type, offers a retry, and the ways on. Same shell as
   the booking link notes (`app/booking/[id]/page.tsx`). */
export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="v3 mx-auto flex min-h-svh max-w-2xl flex-col justify-center gap-4 px-4 py-24" role="alert">
      <span className="lbl mute">Something broke</span>
      <p>This page did not load. Try again, or come back to it in a minute.</p>
      <div className="ctas">
        <button type="button" className="btn fill" onClick={reset}>
          Try again
        </button>
        <Link href="/portfolio" className="btn">
          See the work
        </Link>
        <Link href="/contact/form" className="btn">
          Inquire
        </Link>
      </div>
    </section>
  );
}
