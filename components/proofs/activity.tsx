"use client";

/* ── a gallery's Activity on Astryx ───────────────────────────────
 * The classic Activity rebuilt for the
 * Astryx proofs desk: pick a visitor, their facts, the most picked frames,
 * the event log, Export CSV, and Forget for his own test visits. Same data (`p.viewers`), no new reads.
 * Visitors come in two sections: the client (the gallery's address, or whoever sent the selects) and
 * guests the link was passed to. Guests stay off Leads unless Make lead puts one there.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Text } from "@astryxdesign/core/Text";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { proofApi, type ProofRow } from "@/lib/proofs/proof-desk";
import { clientOrder, publicId, THUMB_W, type ViewerEvent } from "@/lib/proofs/proof-model";
import { stampPT } from "@/lib/admin/admin-call";
import { errorText } from "@/lib/utils";
import { canonicalEmail } from "@/lib/seal";

/** Guests shown before "Show all": a wedding can bring dozens. */
const GUESTS_SHOWN = 5;
/** A small ghost Button's own inline padding: the facts line starts where the name's text does. */
const ROW_INSET = 12;

const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const secs = (n: number) => (n < 90 ? `${Math.round(n)} s` : `${Math.round(n / 60)} min`);

export function ActivityDesk({ p, changed }: { p: ProofRow; changed: () => void }) {
  const people = Object.entries(p.viewers ?? {}).sort((a, b) => b[1].last.localeCompare(a[1].last));
  const [who, setWho] = React.useState(people[0]?.[0] ?? "");
  const [note, setNote] = React.useState<string | null>(null);
  const [allGuests, setAllGuests] = React.useState(false);
  const [made, setMade] = React.useState<Set<string>>(() => new Set());
  if (!people.length)
    return (
      <Text type="code" size="sm" color="secondary">
        Nobody has opened it yet. Each address typed at the gate shows here.
      </Text>
    );
  const file = (id?: string) => (id ? (p.frames.find((f) => f.id === id)?.file ?? id) : "");
  // The proof number the client sees.
  const order = clientOrder(p.frames, p.order);
  const num = (id?: string) => (id ? `#${order.findIndex((f) => f.id === id) + 1}` : "");
  const models = [...new Set((p.finals ?? []).map((f) => f.model).filter((m): m is string => !!m))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
  const isModel = (id?: string) => !!id && models.includes(id);
  const SAID: Record<ViewerEvent["kind"], (id?: string) => string> = {
    open: () => "opened",
    pick: (id) => `picked ${num(id)}`,
    unpick: (id) => `unpicked ${num(id)}`,
    review: () => "reviewed",
    pay: () => "paid",
    send: () => "sent selects",
    download: (id) =>
      id === "all" ? "downloaded all" : isModel(id) ? `downloaded ${id} zip` : `saved ${p.finals?.find((f) => f.id === id)?.file ?? id}`,
  };
  // Deliveries: every download under the address that took it, and which models went.
  const dlOf = (x: (typeof people)[number][1]) => x.events.filter((e) => e.kind === "download");
  const what = (id?: string) => (id === "all" ? "all" : isModel(id) ? `${id} zip` : (p.finals?.find((f) => f.id === id)?.file ?? id ?? ""));
  const takenBy = (m: string) => [
    ...new Set(
      people
        .filter(([, x]) => dlOf(x).some((e) => e.id === m || e.id === "all" || p.finals?.find((f) => f.id === e.id)?.model === m))
        .map(([k, x]) => x.name ?? k),
    ),
  ];
  const tally = new Map<string, number>();
  for (const [, v] of people) for (const id of v.picks) tally.set(id, (tally.get(id) ?? 0) + 1);
  const top = [...tally].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const [email, v] = people.find(([k]) => k === who) ?? people[0];
  const sent = p.submittedBy?.toLowerCase() === email;
  const longest = Object.entries(v.looks).sort((a, b) => b[1] - a[1])[0];
  const unpicked = v.events.filter((e) => e.kind === "unpick").length;

  // His own test visits: off this gallery's Activity and off Leads. Sent selects stay.
  const forget = async () => {
    if (!confirm(`Forget ${email}'s visits to "${p.name}"? They leave this Activity, and Leads if they were on it. Sent selects stay.`))
      return;
    try {
      await proofApi({ method: "POST", path: "/action", body: JSON.stringify({ action: "forget", token: p.token, email }) });
      setNote(`${email} forgotten.`);
      changed();
    } catch (e) {
      setNote(errorText(e));
    }
  };

  // The client: the gallery's own address, or whoever sent the selects. Everyone else is a guest.
  const isClient = (k: string) =>
    (!!p.email && canonicalEmail(p.email) === canonicalEmail(k)) ||
    (!!p.submittedBy && canonicalEmail(p.submittedBy) === canonicalEmail(k));
  const clients = people.filter(([k]) => isClient(k));
  const guests = people.filter(([k]) => !isClient(k));
  const shownGuests = allGuests ? guests : guests.slice(0, GUESTS_SHOWN);

  const makeLead = async (k: string) => {
    try {
      const r = (await proofApi({
        method: "POST",
        path: "/action",
        body: JSON.stringify({ action: "lead", token: p.token, email: k }),
      })) as {
        status?: string;
      };
      setMade((m) => new Set(m).add(k));
      setNote(r?.status === "same" ? `${k} is already on Leads.` : `${k} added to Leads.`);
    } catch (e) {
      setNote(errorText(e));
    }
  };

  /** One visitor in a section: who, opens and downloads; a tap shows their detail below. */
  const row = ([k, x]: (typeof people)[number], guest: boolean) => {
    const dl = dlOf(x);
    const facts = [
      `${x.visits} ${x.visits === 1 ? "open" : "opens"}`,
      p.finals?.length
        ? dl.length
          ? `downloaded ${[...new Set(dl.map((e) => what(e.id)))].join(", ")}`
          : "no downloads"
        : `${x.picks.length} picks`,
      `last ${stampPT(x.last)}`,
    ];
    // The name on its own line, so a long address never squeezes it; the facts and Make lead below, lined up with the name's text.
    return (
      <VStack key={k} gap={0}>
        <div>
          <Button
            label={x.name ? `${x.name} · ${k}` : k}
            variant={k === email ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setWho(k)}
          />
        </div>
        <HStack gap={2} vAlign="center" style={{ paddingInlineStart: ROW_INSET }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Text type="code" size="sm" color="secondary">
              {facts.join(" · ")}
            </Text>
          </div>
          {guest ? (
            made.has(k) ? (
              <Badge label="On Leads" variant="success" />
            ) : (
              <Button label="Make lead" variant="ghost" size="sm" clickAction={() => makeLead(k)} />
            )
          ) : null}
        </HStack>
      </VStack>
    );
  };

  const exportCsv = () => {
    const rows = [["email", "time", "event", "frame", "file", "device", "place"]];
    for (const [k, x] of people)
      for (const e of x.events) rows.push([k, e.at, e.kind, num(e.id), file(e.id), e.device ?? "", e.place ?? ""]);
    for (const [k, x] of people)
      for (const [id, ms] of Object.entries(x.looks)) rows.push([k, x.last, "look", num(id), file(id), `${Math.round(ms / 1000)} s`, ""]);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\n")], { type: "text/csv" }));
    a.download = `${p.name.replace(/[^\w-]+/g, "-")}-activity.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <VStack gap={4}>
      <VStack gap={3}>
        <VStack gap={1}>
          <Text type="code" size="xsm" color="accent" weight="medium">
            CLIENT
          </Text>
          {clients.length ? (
            clients.map((x) => row(x, false))
          ) : (
            <Text type="code" size="sm" color="secondary">
              The client has not opened it yet.
            </Text>
          )}
        </VStack>
        {guests.length ? (
          <VStack gap={1}>
            <Text type="code" size="xsm" color="accent" weight="medium">
              GUESTS · {guests.length}
            </Text>
            {shownGuests.map((x) => row(x, true))}
            {guests.length > GUESTS_SHOWN ? (
              <Button
                label={allGuests ? "Show fewer" : `Show all ${guests.length}`}
                variant="ghost"
                size="sm"
                onClick={() => setAllGuests((a) => !a)}
              />
            ) : null}
          </VStack>
        ) : null}
      </VStack>
      <HStack gap={2} vAlign="center">
        <div style={{ flex: 1, minWidth: 0 }}>
          <Text type="code" size="xsm" color="accent" weight="medium">
            {(v.name ? `${v.name} · ${email}` : email).toUpperCase()}
          </Text>
        </div>
        <Button label="Export CSV" variant="ghost" size="sm" onClick={exportCsv} />
        <Button label="Forget" variant="ghost" size="sm" clickAction={forget} />
      </HStack>
      {note ? (
        <Text type="supporting" role="status">
          {note}
        </Text>
      ) : null}
      <MetadataList>
        <MetadataListItem label="First open">{stampPT(v.first)}</MetadataListItem>
        <MetadataListItem label="Last seen">{stampPT(v.last)}</MetadataListItem>
        <MetadataListItem label="Visits">{v.visits}</MetadataListItem>
        <MetadataListItem label="Time in gallery">{secs(v.seconds)}</MetadataListItem>
        <MetadataListItem label="Devices">{v.devices.join(", ") || "Unknown"}</MetadataListItem>
        <MetadataListItem label="Location">{v.places.join(" · ") || "Unknown"}</MetadataListItem>
        <MetadataListItem label="Frames viewed">
          {Object.keys(v.looks).length} of {p.frames.length}
        </MetadataListItem>
        <MetadataListItem label="Picks">{v.picks.length}</MetadataListItem>
        <MetadataListItem label="Changed mind">{unpicked} unpicked</MetadataListItem>
        <MetadataListItem label="Longest look">{longest ? `${num(longest[0])} · ${secs(longest[1] / 1000)}` : "None yet"}</MetadataListItem>
        <MetadataListItem label="Paid">{sent && p.paid ? `$${(p.paid.amount / 100).toFixed(0)} · Stripe` : "No"}</MetadataListItem>
      </MetadataList>
      {top.length ? (
        <VStack gap={2}>
          <Text type="code" size="xsm" color="accent" weight="medium">
            MOST PICKED
          </Text>
          <HStack gap={1} wrap="wrap">
            {top.map(([id, c]) => (
              <VStack key={id} gap={0} hAlign="center">
                {/* eslint-disable-next-line @next/next/no-img-element -- private proof frame */}
                <img
                  src={`/proof/${publicId(p)}/f/${id}?w=${THUMB_W}`}
                  alt={num(id)}
                  style={{ width: 48, aspectRatio: "3 / 4", objectFit: "cover" }}
                />
                <Badge label={String(c)} variant="neutral" />
              </VStack>
            ))}
          </HStack>
        </VStack>
      ) : null}
      {models.length ? (
        <VStack gap={1}>
          <Text type="code" size="xsm" color="accent" weight="medium">
            BY MODEL · {models.filter((m) => takenBy(m).length).length} OF {models.length} TAKEN
          </Text>
          {models.map((m) => (
            <Text key={m} type="code" size="sm" color={takenBy(m).length ? undefined : "secondary"}>
              {m} · {takenBy(m).join(", ") || "not taken"}
            </Text>
          ))}
        </VStack>
      ) : null}
      <VStack gap={0}>
        {[...v.events].reverse().map((e, i) => (
          <Text key={i} type="code" size="sm" color={e.kind === "pick" ? "accent" : "secondary"}>
            {stampPT(e.at)} · {SAID[e.kind](e.id)}
            {e.kind === "open" ? ` · ${[e.device, e.place].filter(Boolean).join(" · ")}` : e.id ? ` · ${file(e.id)}` : ""}
          </Text>
        ))}
      </VStack>
    </VStack>
  );
}
