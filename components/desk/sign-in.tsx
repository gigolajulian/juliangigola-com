"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { btn, primary } from "@/components/desk/chrome";

/** A desk's locked state: the Cloudflare Access sign-in ran out or is missing. A reload asks for it again. */
export function LockedGate({ desk }: { desk: string }) {
  return (
    <div className="grid max-w-md gap-4 py-10 normal-case">
      <h1 className="sr-only">{desk}</h1>
      <p className="text-[15px]">Signed out. Reload to sign in again.</p>
      <button type="button" onClick={() => location.reload()} className={cn(btn, primary, "justify-self-start")}>
        Sign in again
      </button>
    </div>
  );
}
