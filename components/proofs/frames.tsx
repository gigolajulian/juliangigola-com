"use client";

/* ── the Frames tab: every frame in the order the client sees it ──
 * Numbered as the client's gallery and receipt number them (`clientOrder`).
 * Tap to select; on a mouse, drag a frame (or the selection) to a new spot.
 * Then move to a number, start or end, make one the cover (the link preview),
 * or remove. A new order saves only on Save order: one write, not one per move.
 * Locked once selects are in (the receipt's numbers), after delivery, while
 * archived, and while Proof Drop is still uploading into this gallery.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { proofApi, cardCrop, type ProofRow } from "@/lib/proofs/proof-desk";
import { clientOrder, orderLock, shotOrder } from "@/lib/proofs/proof-model";
import { errorText } from "@/lib/utils";
import { useDevice } from "@/lib/device";
import { useDeskSrc, useNear } from "@/components/proofs/desk-src";

const thumb = (p: ProofRow, id: string) => `/api/proof/img?token=${p.token}&id=${encodeURIComponent(id)}`;
const ids = (f: { id: string }[]) => f.map((x) => x.id);
const pad = (n: number) => String(n).padStart(3, "0");

/** `ids` moved together, in their current order, to index `to` of the list without them. */
export function moveIds(order: string[], moving: string[], to: number): string[] {
  const set = new Set(moving);
  const rest = order.filter((id) => !set.has(id));
  const block = order.filter((id) => set.has(id));
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, ...block);
  return rest;
}

const Tile = React.memo(function Tile({
  url,
  n,
  id,
  selected,
  cover,
  locked,
  draggable,
  onTap,
  onDrag,
  onDropAt,
}: {
  url: string;
  n: number;
  id: string;
  selected: boolean;
  cover: boolean;
  locked: boolean;
  draggable: boolean;
  onTap: (id: string) => void;
  onDrag: (id: string | null) => void;
  onDropAt: (id: string) => void;
}) {
  const [ref, near] = useNear<HTMLButtonElement>();
  const src = useDeskSrc(url, near);
  const [over, setOver] = React.useState(false);
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={locked ? undefined : selected}
      aria-label={`Frame ${n}${cover ? ", cover" : ""}`}
      aria-disabled={locked || undefined}
      draggable={draggable}
      onClick={() => !locked && onTap(id)}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDrag(id);
      }}
      onDragEnd={() => onDrag(null)}
      onDragOver={(e) => {
        if (!draggable) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onDropAt(id);
      }}
      style={{
        position: "relative",
        aspectRatio: "4 / 5",
        padding: 0,
        border: 0,
        borderRadius: 4,
        overflow: "hidden",
        background: "#000",
        cursor: locked ? "default" : "pointer",
        outline: selected ? "2px solid var(--color-text-primary, #f1f1f1)" : undefined,
        outlineOffset: -2,
        boxShadow: over ? "inset 3px 0 0 var(--color-border-blue, #5aa0f8)" : undefined,
        WebkitUserSelect: "none",
        userSelect: "none",
      }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- private proof frames, fetched with the admin key
        <img src={src} alt="" draggable={false} style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }} />
      ) : null}
      <span
        style={{
          position: "absolute",
          left: 4,
          top: 4,
          font: '500 10px/1 var(--font-plex-mono, "IBM Plex Mono", ui-monospace, monospace)',
          padding: "3px 4px",
          borderRadius: 3,
          background: selected ? "#fff" : "#000a",
          color: selected ? "#111" : "#fff",
        }}
      >
        {pad(n)}
      </span>
      {cover ? (
        <span style={{ position: "absolute", left: 4, bottom: 4, fontSize: 10, padding: "2px 5px", borderRadius: 3, background: "#fff", color: "#111" }}>
          Cover
        </span>
      ) : null}
    </button>
  );
});

export function FramesTab({ p, changed, busy }: { p: ProofRow; changed: () => void; busy: boolean }) {
  const saved = React.useMemo(() => ids(clientOrder(p.frames, p.order)), [p.frames, p.order]);
  const [edit, setEdit] = React.useState<string[] | null>(null);
  // The order just saved: once the reloaded gallery shows it, the server's order is the truth again
  // (frames that arrive later then land where the server puts them).
  const [sent, setSent] = React.useState<string | null>(null);
  const draft = edit && saved.join() !== sent ? edit : null;
  // A draft keeps the frames that still exist, and frames that arrived since go at the end.
  const shown = React.useMemo(() => (draft ? ids(clientOrder(p.frames, draft)) : saved), [draft, saved, p.frames]);
  const dirty = !!draft && shown.join() !== saved.join() && shown.join() !== sent;
  const setDraft = (d: string[] | null) => {
    setSent(null);
    setEdit(d);
  };
  const [sel, setSel] = React.useState<Set<string>>(new Set());
  const [to, setTo] = React.useState("1");
  const [confirming, setConfirming] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const fine = useDevice("fine");
  const drag = React.useRef<string | null>(null);

  const lock = orderLock(p) ?? (busy ? "Still uploading from the Publish folder. Order and remove wait until it is done." : null);
  const cover = p.card?.id ?? p.frames[0]?.id;
  const custom = !!p.order?.length;

  const tap = React.useCallback((id: string) => {
    setConfirming(false);
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }, []);
  const moveTo = (index: number) => {
    setDraft(moveIds(shown, [...sel], index));
    setSel(new Set());
    setNote(null);
  };
  const onDrag = React.useCallback((id: string | null) => {
    drag.current = id;
  }, []);
  const shownRef = React.useRef(shown);
  const selRef = React.useRef(sel);
  React.useEffect(() => {
    shownRef.current = shown;
    selRef.current = sel;
  });
  const onDropAt = React.useCallback((target: string) => {
    const from = drag.current;
    drag.current = null;
    if (!from) return;
    const moving = selRef.current.has(from) ? [...selRef.current] : [from];
    if (moving.includes(target)) return;
    const rest = shownRef.current.filter((id) => !moving.includes(id));
    setSent(null);
    setEdit(moveIds(shownRef.current, moving, rest.indexOf(target)));
    setSel(new Set());
  }, []);

  const call = async (run: () => Promise<unknown>, done: string) => {
    setSaving(true);
    setNote(null);
    try {
      await run();
      setNote(done);
      changed();
      return true;
    } catch (e) {
      setNote(errorText(e));
      return false;
    } finally {
      setSaving(false);
    }
  };
  const save = async () => {
    // The same as shot order saves as none, so frames added later still land by capture time.
    const order = shown.join() === ids(shotOrder(p.frames)).join() ? null : shown;
    // The draft stays until the reloaded list matches it, so the grid never flicks back to the old order.
    const key = shown.join();
    if (await call(() => proofApi({ method: "PATCH", path: "/gallery", body: JSON.stringify({ token: p.token, order }) }), "Order saved. The gallery and every mail use it."))
      setSent(key);
  };
  const toShot = async () => {
    setDraft(null);
    await call(() => proofApi({ method: "PATCH", path: "/gallery", body: JSON.stringify({ token: p.token, order: null }) }), "Back to shot order.");
  };
  const makeCover = async () => {
    const f = p.frames.find((x) => sel.has(x.id));
    const card = f && cardCrop(f, 0.5);
    if (!card) return setNote("This frame came with no size, so it cannot be the cover.");
    const ok = await call(
      () => proofApi({ method: "PATCH", path: "/gallery", body: JSON.stringify({ token: p.token, card }) }),
      "Cover saved. The link preview uses it.",
    );
    if (ok) setSel(new Set());
  };
  const remove = () => {
    const gone = shown.filter((id) => sel.has(id));
    // Never an empty list: the gallery's own DELETE with no ids removes the whole gallery.
    if (!gone.length) return;
    return call(
      () => proofApi({ method: "DELETE", path: `?token=${encodeURIComponent(p.token)}&ids=${gone.map(encodeURIComponent).join(",")}` }),
      `${gone.length} removed.`,
    ).then((ok) => {
      if (!ok) return;
      setSel(new Set());
      setConfirming(false);
      setEdit((d) => d && d.filter((id) => !gone.includes(id)));
    });
  };

  if (p.deliveredAt || p.purgedAt)
    return <Text type="supporting">{p.purgedAt ? "Its photos are off the server." : "Delivered. The finals are what the client sees now."}</Text>;
  if (!p.frames.length)
    return <Text type="supporting">No frames yet. They arrive from the Publish folder or Lightroom.</Text>;
  const n = sel.size;
  const many = n === 1 ? "it" : "them";
  return (
    <VStack gap={3}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <div style={{ flex: 1, minWidth: 0 }}>
          <Text type="supporting">
            {shown.length} frames · {custom || dirty ? "your order" : "shot order, by capture time"}
          </Text>
        </div>
        {custom && !dirty && !lock ? <Button label="Back to shot order" size="sm" variant="ghost" isDisabled={saving} clickAction={toShot} /> : null}
      </HStack>
      {lock ? (
        <Card variant="muted" padding={3} width="100%">
          <Text type="supporting">
            {p.submittedAt && !p.deliveredAt && !p.archivedAt
              ? "Selects are in. Order and frames are locked so the proof numbers in the client's receipt stay true. Reopen for changes unlocks them."
              : lock}
          </Text>
        </Card>
      ) : (
        <Text type="supporting">{fine ? "Tap to select. Drag a frame to move it." : "Tap to select, then move."}</Text>
      )}
      <div style={{ display: "grid", gap: 6, gridTemplateColumns: "repeat(auto-fill, minmax(88px, 1fr))" }}>
        {shown.map((id, i) => (
          <Tile
            key={id}
            id={id}
            url={thumb(p, id)}
            n={i + 1}
            selected={sel.has(id)}
            cover={id === cover}
            locked={!!lock}
            draggable={fine && !lock}
            onTap={tap}
            onDrag={onDrag}
            onDropAt={onDropAt}
          />
        ))}
      </div>
      {dirty || (n && !lock) || note ? (
        <div style={{ position: "sticky", bottom: 0, zIndex: 1 }}>
          <Card padding={3} width="100%">
            <VStack gap={2}>
              {dirty ? (
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Text>Order changed, not saved</Text>
                  </div>
                  <Button
                    label="Discard"
                    size="sm"
                    variant="ghost"
                    onClick={() => setDraft(null)}
                  />
                  <Button label="Save order" size="sm" variant="primary" isDisabled={saving || !!lock} clickAction={save} />
                </HStack>
              ) : null}
              {n && !lock ? (
                confirming ? (
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Text type="supporting">
                        Remove {n} {n === 1 ? "frame" : "frames"}? The client stops seeing {many} and the web copies go. Your files and Lightroom stay as
                        they are; publishing {many} again brings {many} back.
                      </Text>
                    </div>
                    <Button label="Keep" size="sm" variant="ghost" onClick={() => setConfirming(false)} />
                    <Button label={`Remove ${n}`} size="sm" variant="destructive" isDisabled={saving} clickAction={remove} />
                  </HStack>
                ) : (
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Text>{n} selected, to #</Text>
                    <div style={{ width: 64 }}>
                      <TextInput label="Move to number" isLabelHidden size="sm" inputMode="numeric" value={to} onChange={setTo} />
                    </div>
                    <Button
                      label="Move"
                      size="sm"
                      isDisabled={!(Number(to) >= 1)}
                      onClick={() => moveTo(Math.round(Number(to)) - 1)}
                    />
                    <Button label="Start" size="sm" onClick={() => moveTo(0)} />
                    <Button label="End" size="sm" onClick={() => moveTo(shown.length)} />
                    <Button label="Cover" size="sm" isDisabled={n !== 1 || saving} clickAction={makeCover} />
                    <Button label="Remove" size="sm" variant="destructive" isDisabled={dirty} onClick={() => setConfirming(true)} />
                    <Button label="Clear" size="sm" variant="ghost" onClick={() => setSel(new Set())} />
                    {dirty ? <Text type="supporting">Save or discard the order to remove frames.</Text> : null}
                  </HStack>
                )
              ) : null}
              {note ? (
                <Text type="supporting" role="status">
                  {note}
                </Text>
              ) : null}
            </VStack>
          </Card>
        </div>
      ) : null}
    </VStack>
  );
}
