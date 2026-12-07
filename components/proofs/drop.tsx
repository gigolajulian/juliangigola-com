"use client";

/* ── Proof Drop, the LEADS desktop app's half on the desk ──────────
 * Inside the LEADS window (Windows, 0.3.0+) the preload hands this page
 * `window.leadsShell.proofs`: the D:\Publish to site folders it uploads.
 * Contract: LEADS DESKTOP `preload.js`, notes `proof-drop-bridge.md`.
 * In a browser, or on a Mac, it is undefined and nothing here draws.
 * Nothing here mails anyone: Send stays a button on the gallery.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Badge, type BadgeVariant } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { errorText } from "@/lib/utils";

export type DropPhase = "empty" | "exporting" | "queued" | "uploading" | "on-site" | "failed";
export type DropGallery = {
  folder: string;
  name: string;
  token: string | null;
  url: string | null;
  phase: DropPhase;
  done: number;
  total: number;
  failed: { file: string; why: string }[];
  updatedAt: string;
};
export type DropState = { root: string; key: "ok" | "missing" | "refused" | "offline"; paused: boolean; galleries: DropGallery[] };
type Bridge = {
  state(): Promise<DropState>;
  onState(cb: (s: DropState) => void): () => void;
  openFolder(folder?: string): unknown;
  newGallery(name: string): Promise<{ folder: string }>;
  retry(folder: string): unknown;
};

const bridge = (): Bridge | undefined =>
  typeof window === "undefined" ? undefined : (window as { leadsShell?: { proofs?: Bridge } }).leadsShell?.proofs;

// The preload sets the bridge before any page script runs and never changes it: nothing to subscribe to.
const noSubscribe = () => () => {};
const noBridge = () => undefined;

/** The bridge and its live state; both undefined outside the LEADS app. `landed` runs when a folder reaches the site. */
export function useProofDrop(landed?: () => void) {
  // Undefined on the server and in the hydrating render, then the preload's bridge: no hydration mismatch.
  const b = React.useSyncExternalStore(noSubscribe, bridge, noBridge);
  const [state, setState] = React.useState<DropState>();
  const was = React.useRef<Record<string, DropPhase>>({});
  const land = React.useRef(landed);
  React.useEffect(() => {
    land.current = landed;
  });
  React.useEffect(() => {
    const br = b;
    if (!br) return;
    const take = (s: DropState) => {
      // The list reloads only when a folder changes phase (a gallery was made, or finished), never per frame.
      const moved = s.galleries.some((g) => was.current[g.folder] !== undefined && was.current[g.folder] !== g.phase);
      was.current = Object.fromEntries(s.galleries.map((g) => [g.folder, g.phase]));
      setState(s);
      if (moved) land.current?.();
    };
    void br.state().then(take, () => {});
    return br.onState(take);
  }, [b]);
  return { bridge: b, state };
}

/** True while Proof Drop is still putting frames into this gallery: order and remove wait for it. */
export const dropBusy = (s: DropState | undefined, token: string) =>
  !!s?.galleries.some((g) => g.token === token && (g.phase === "queued" || g.phase === "uploading" || g.phase === "exporting"));

const PHASE: Record<DropPhase, [string, BadgeVariant]> = {
  empty: ["Empty", "neutral"],
  exporting: ["Exporting", "orange"],
  queued: ["Waiting", "neutral"],
  uploading: ["Uploading", "blue"],
  failed: ["Failed", "red"],
  "on-site": ["On the site", "green"],
};
const KEY_LINE: Record<DropState["key"], string> = {
  ok: "watching",
  missing: "no site key in LEADS yet",
  refused: "the site did not take the key",
  offline: "cannot reach juliangigola.com, trying again",
};

function line(g: DropGallery) {
  if (g.phase === "empty") return "No photos yet. Export into the folder.";
  if (g.phase === "exporting") return `${g.total} files so far. Uploads start once the folder is quiet for 10 seconds.`;
  if (g.phase === "queued") return `${g.total} photos, waiting to upload`;
  if (g.phase === "uploading") return `${g.done} of ${g.total} up`;
  if (g.phase === "failed")
    return `${g.done} of ${g.total} up. ${g.failed.length} did not go${g.failed[0] ? `: ${g.failed[0].file}, ${g.failed[0].why}` : ""}.`;
  return `${g.total} photos`;
}

/** The Publish folder card on the galleries list. `open`: show that gallery in the desk. */
export function DropCard({
  bridge: br,
  state,
  open,
  naming,
  setNaming,
}: {
  bridge: Bridge;
  state: DropState | undefined;
  open: (token: string) => void;
  naming: boolean;
  setNaming: (on: boolean) => void;
}) {
  const [name, setName] = React.useState("");
  const [setup, setSetup] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const all = state?.galleries ?? [];
  // Every folder still working, then the three that reached the site last.
  const rows = [...all.filter((g) => g.phase !== "on-site"), ...all.filter((g) => g.phase === "on-site").slice(0, 3)];
  const make = async () => {
    try {
      const r = await br.newGallery(name.trim());
      setNote(`Made the folder "${r.folder}" and opened it. Export into it.`);
      setName("");
      setNaming(false);
    } catch (e) {
      setNote(errorText(e));
    }
  };
  const call = (f: () => unknown) => {
    try {
      void Promise.resolve(f()).catch((e: unknown) => setNote(errorText(e)));
    } catch (e) {
      setNote(errorText(e));
    }
  };
  return (
    <Card padding={4} width="100%">
      <VStack gap={3}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <div style={{ flex: 1, minWidth: 0 }}>
            <Heading level={3}>Publish folder</Heading>
          </div>
          <Text type="supporting">
            {state ? `${state.root} · ${state.paused ? "paused" : KEY_LINE[state.key]}` : "Loading"}
          </Text>
        </HStack>
        {rows.map((g) => (
          <VStack gap={1} key={g.folder}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <div style={{ flex: 1, minWidth: 0 }}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  {g.token ? (
                    <Button label={g.name} variant="ghost" size="sm" onClick={() => open(g.token!)} />
                  ) : (
                    <Text weight="semibold">{g.name}</Text>
                  )}
                  <Badge label={g.phase === "failed" ? `${g.failed.length} failed` : PHASE[g.phase][0]} variant={PHASE[g.phase][1]} />
                </HStack>
                <Text type="supporting">{line(g)}</Text>
              </div>
              {g.phase === "failed" ? <Button label="Retry" size="sm" onClick={() => call(() => br.retry(g.folder))} /> : null}
              <Button label="Open folder" size="sm" variant="ghost" onClick={() => call(() => br.openFolder(g.folder))} />
            </HStack>
            {g.phase === "uploading" && g.total ? (
              <ProgressBar label={`${g.name} upload`} isLabelHidden value={g.done} max={g.total} />
            ) : null}
          </VStack>
        ))}
        {state && !rows.length ? <Text type="supporting">No folders yet.</Text> : null}
        {naming ? (
          <VStack gap={2}>
            <HStack gap={2} vAlign="end">
              <div style={{ flex: 1, minWidth: 0 }}>
                <TextInput label="Gallery name" value={name} onChange={setName} placeholder="Client, shoot" />
              </div>
              <Button label="Create folder" variant="primary" isDisabled={!name.trim()} clickAction={make} />
              <Button label="Cancel" variant="ghost" onClick={() => setNaming(false)} />
            </HStack>
            <Text type="supporting">Makes {state?.root ?? "the Publish folder"}\{name.trim() || "<name>"} and opens it. The gallery appears here.</Text>
          </VStack>
        ) : (
          <HStack gap={2} wrap="wrap">
            <Button label="New gallery" variant="primary" size="sm" onClick={() => setNaming(true)} />
            <Button label={setup ? "Hide how to export" : "How to export"} variant="ghost" size="sm" onClick={() => setSetup(!setup)} />
            <Button label="Open Publish folder" variant="ghost" size="sm" onClick={() => call(() => br.openFolder())} />
          </HStack>
        )}
        {setup ? (
          <Card variant="muted" padding={3} width="100%">
            <VStack gap={1}>
              <Text>1. In Lightroom, select the photos and Export with the &ldquo;Proof Drop&rdquo; preset: JPEG, sRGB, quality 100, full size, all metadata.</Text>
              <Text>2. Export to {state?.root ?? "D:\\Publish to site"}\&lt;client&gt;. The folder name becomes the gallery name.</Text>
              <Text>3. LEADS resizes to 2000 px and strips the metadata before upload.</Text>
              <Text>4. Leave the folder alone for 10 seconds. The upload starts on its own.</Text>
              <Text>5. Check the frames here, then Preview email and Send. Nothing mails on its own.</Text>
            </VStack>
          </Card>
        ) : null}
        {note ? (
          <Text type="supporting" role="status">
            {note}
          </Text>
        ) : null}
      </VStack>
    </Card>
  );
}
