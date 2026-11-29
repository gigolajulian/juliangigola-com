"use client";

import dynamic from "next/dynamic";

/* The 404's client parts, loaded only when the 404 renders. Imported straight from app/not-found.tsx they rode in
   every page's first JS (the root not-found is part of every route's tree). Still server-rendered. */
export const NotFoundScene = dynamic(() => import("./not-found-scene").then((m) => m.NotFoundScene));
export const DriftWall = dynamic(() => import("@/components/drift-wall").then((m) => m.DriftWall));
