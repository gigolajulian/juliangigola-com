"use client";

import * as React from "react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";

/** next/link that prefetches on intent only (pointer over, touch down, focus), never because it is on screen.
 *  The header and footer links sit on every page, so viewport prefetch pulled Home, Portfolio, About, Book and
 *  their code into /legal and /contact after load: about 130 KB a page on a desktop (Mac recheck of v3.0.455).
 *  Home keeps the viewport prefetch: on a phone a Home tap took 400 to 1,200 ms without it, about 160 ms with it (QA, Julian: "keep home"). */
export default function Link({ href, onPointerEnter, onTouchStart, onFocus, ...rest }: React.ComponentProps<typeof NextLink>) {
  const router = useRouter();
  const go = () => typeof href === "string" && router.prefetch(href);
  return (
    <NextLink
      href={href}
      prefetch={href === "/" ? undefined : false}
      onPointerEnter={(e) => (go(), onPointerEnter?.(e))}
      onTouchStart={(e) => (go(), onTouchStart?.(e))}
      onFocus={(e) => (go(), onFocus?.(e))}
      {...rest}
    />
  );
}
