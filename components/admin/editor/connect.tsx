import * as React from "react";
import { Orb } from "@/components/effects/orb";
import type { Status } from "@/lib/admin/publish";
import { REPO } from "@/lib/admin/github-repo";
import { cn } from "@/lib/utils";

/* The sign-in note and the status line under the editor (`editor.tsx`). */

/** Shown when the repo could not be read: publishing needs the Cloudflare Access sign-in, which a reload asks for. */
export function Connect({ status }: { status: Status }) {
  return (
    <div className="mt-12 flex max-w-prose flex-col gap-4">
      <p className="text-sm leading-relaxed text-muted-foreground">Publishing needs the /admin sign-in. Reload this page to sign in again.</p>
      <button
        type="button"
        onClick={() => location.reload()}
        className="label self-start border border-foreground bg-foreground px-6 py-4 text-background press hoverable:hover:opacity-90 active:scale-[0.98]"
      >
        Sign in again
      </button>
      <PublishStatus status={status} />
    </div>
  );
}

/** The editor's status line: connecting, publishing, and the link to watch the deploy once saved. */
export function PublishStatus({ status }: { status: Status }) {
  if (status.kind === "idle") return null;

  return (
    <p
      // Announced, because the outcome of a publish is the whole point and it
      // happens away from where the pointer is.
      role="status"
      className={cn("flex items-center gap-2 text-sm", status.kind === "error" ? "text-accent" : "text-muted-foreground")}
    >
      {status.kind === "working" ? <Orb state="connecting" size={20} /> : null}
      {status.message}
      {status.kind === "saved" ? (
        <>
          {" "}
          <a
            // Workers Builds, not GitHub Actions — the workflow file is gone
            // and deploys are driven from the Cloudflare side now.
            href={`https://github.com/${REPO.owner}/${REPO.repo}/commits/${REPO.branch}`}
            target="_blank"
            rel="noreferrer"
            className="text-foreground underline underline-offset-4"
          >
            Watch the deploy
          </a>
        </>
      ) : null}
    </p>
  );
}
