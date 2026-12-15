"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, type ComponentProps } from "react";

/* The 404's client parts, loaded only when the 404 renders. Imported straight from app/not-found.tsx they rode in
   every page's first JS (the root not-found is part of every route's tree). Still server-rendered. */
export const NotFoundScene = dynamic(() => import("./not-found-scene").then((m) => m.NotFoundScene));
const Wall = dynamic(() => import("@/components/drift-wall").then((m) => m.DriftWall));

/* The wall mounts after the 404's words have painted: on a phone its 26 tiles were the LCP (4.6 s) and the first
   second's bytes. The page reads first, then the room fills in. */
export function DriftWall(props: ComponentProps<typeof Wall>) {
  const [on, set] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => set(true), 400);
    return () => clearTimeout(t);
  }, []);
  return on ? <Wall {...props} /> : null;
}
