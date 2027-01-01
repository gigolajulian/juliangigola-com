"use client";

/* ── contracts in the desk ────────────────────────────────────────
 * Contracts in Leads. On a lead: pick a
 * template, the text fills from the lead, edit it, Send (mail) or Copy
 * link. Where a yes is asked for (`yesAsked`) both wait for a yes to the quote. Signed: who and when, and the signed copy to download. In
 * Settings: the contract templates. All through /api/contract.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { HStack, VStack, Card } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Selector } from "@astryxdesign/core/Selector";
import { adminBlob, adminCall, stampPT } from "@/lib/admin/admin-call";
import { yesAsked } from "@/lib/leads/deal-rules";
import { Pill } from "@/components/leads/look";
import { useUnsaved } from "@/components/leads/unsaved";
import { dayLabel } from "@/lib/leads/lead-desk";
import { errorText } from "@/lib/utils";
import type { Lead } from "@/lib/leads/leads";
import type { Contract, ContractTemplate } from "@/lib/contracts/contract";

type Got = { contract: Contract | null; url: string | null; error?: string; /** The lead as a send left it. */ lead?: Lead };
const api = <T,>({ path = "", ...init }: RequestInit & { path?: string } = {}) => adminCall<T>(`/api/contract${path}`, init);

/** The signed copy, through the desk's key: a file, never opened on this origin. */
async function downloadCopy(c: Contract) {
  const blob = await adminBlob(`/api/contract?copy=${c.id}`, "Download failed");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `Contract - ${c.to.name}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** One lead's contract, under Paperwork. `changed` takes the lead as a send left it (its Contract status moved);
    `waits`: they have not said yes to the quote, so it can be prepared but not sent (the server refuses too).
    `line`: one line of the Deal panel (lib/flags/leadlook.ts), with the same sheet under it. */
export function ContractBlock({
  leadId,
  changed,
  waits = false,
  line = false,
}: {
  leadId: string;
  changed: (l?: Lead) => void;
  waits?: boolean;
  line?: boolean;
}) {
  const [got, setGot] = React.useState<Got | null>(null);
  const [templates, setTemplates] = React.useState<ContractTemplate[]>([]);
  const [pick, setPick] = React.useState<string>("");
  const [edit, setEdit] = React.useState<Pick<Contract, "to" | "text"> | null>(null);
  const [note, setNote] = React.useState<string | null>(null);
  // Said under Make contract: without the list, a new contract would go out on no template.
  const [noTemplates, setNoTemplates] = React.useState(false);
  // The line's signed copy, folded out.
  const [details, setDetails] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    api<Got>({ path: `?lead=${encodeURIComponent(leadId)}` })
      .then((o) => live && setGot(o))
      .catch((e: unknown) => live && setNote(errorText(e)));
    api<{ templates: ContractTemplate[] }>({ path: "?templates" })
      .then((o) => {
        if (live) {
          setPick(o.templates[0]?.id ?? "");
          setTemplates(o.templates);
        }
      })
      .catch(() => live && setNoTemplates(true));
    return () => {
      live = false;
    };
  }, [leadId]);

  const c = got?.contract ?? null;
  useUnsaved(edit, edit && c ? { to: c.to, text: c.text } : edit);
  const shown = (o: Got) => {
    setGot(o);
    setEdit(null);
  };
  const make = () =>
    api<Got>({ method: "POST", body: JSON.stringify({ lead: leadId, template: pick }) })
      .then((o) => {
        setGot(o);
        setEdit({ to: o.contract!.to, text: o.contract!.text });
        setNote(null);
      })
      .catch((e: unknown) => setNote(errorText(e)));
  // Only a draft the client never saw: the server refuses a sent or signed one too.
  const remove = () => {
    if (!c || !window.confirm("Delete this draft? It cannot be brought back.")) return;
    api<Got>({ method: "DELETE", body: JSON.stringify({ id: c.id }) })
      .then((o) => {
        // Its signed one, when the draft came after one; else none.
        shown({ contract: o.contract, url: o.url });
        setNote("Draft deleted.");
      })
      .catch((e: unknown) => setNote(errorText(e)));
  };
  // The link of a sent one again. Under the rules the server is asked first: the yes may be gone.
  const copyLink = async () => {
    let url = got!.url!;
    try {
      if (yesAsked()) ({ url } = await api<{ url: string }>({ path: `?link=${c!.id}` }));
    } catch (e) {
      return setNote(errorText(e));
    }
    navigator.clipboard.writeText(url).then(
      () => setNote("Link copied."),
      () => setNote(url),
    );
  };
  const save = (send?: "mail" | "link") => {
    if (!c || !edit) return;
    api<Got>({ method: "PATCH", body: JSON.stringify({ id: c.id, ...edit, send }) })
      .then(async (o) => {
        shown(o);
        // Before the clipboard, which may wait on him: the lead's new version is on the page with the sent line.
        if (send) changed(o.lead);
        if (send === "link" && o.url) await navigator.clipboard.writeText(o.url).catch(() => undefined);
        setNote(send === "mail" ? `Sent to ${o.contract?.to.email}.` : send === "link" ? "Link copied." : "Saved.");
      })
      .catch((e: unknown) => setNote(errorText(e)));
  };

  // The signed copy, or the words while they are edited: the block turns into it, and the line opens it under itself.
  const set = (k: keyof Contract["to"]) => (v: string) => setEdit((x) => x && { ...x, to: { ...x.to, [k]: v } });
  const sheet = c?.signed ? (
    <VStack gap={2}>
      <Text>
        Signed by {c.signed.name}, {stampPT(c.signed.at)}
      </Text>
      <Text type="code" size="xsm" color="secondary">
        SHA-256 {c.signed.hash.slice(0, 16)}
      </Text>
      <HStack gap={2} wrap="wrap">
        <Button
          label="Download signed copy"
          variant="secondary"
          size="sm"
          onClick={() => downloadCopy(c).catch((e: unknown) => setNote(errorText(e)))}
        />
        {got?.url ? <Button label="Open" variant="ghost" size="sm" onClick={() => open(got!.url!, "_blank", "noreferrer")} /> : null}
        <Button label="New contract" variant="ghost" size="sm" onClick={make} />
      </HStack>
      {note ? (
        <Text size="sm" color="secondary" role="status">
          {note}
        </Text>
      ) : null}
    </VStack>
  ) : edit && c ? (
    <VStack gap={3}>
      <TextInput label="Client name" value={edit.to.name} onChange={set("name")} />
      <TextInput label="Client email" value={edit.to.email} onChange={set("email")} />
      <TextInput label="Client address" value={edit.to.address ?? ""} onChange={set("address")} />
      <TextArea label="Contract" value={edit.text} onChange={(v) => setEdit({ ...edit, text: v })} rows={14} />
      <HStack gap={2} wrap="wrap">
        {waits ? (
          <>
            <Button label="Save" variant="primary" size="sm" onClick={() => save()} />
            <Button label={line ? "Send after their yes" : "Sending waits for their yes"} variant="secondary" size="sm" isDisabled />
          </>
        ) : (
          <>
            <Button label="Send" variant="primary" size="sm" onClick={() => save("mail")} />
            <Button label="Copy link" variant="secondary" size="sm" onClick={() => save("link")} />
            <Button label="Save" variant="ghost" size="sm" onClick={() => save()} />
          </>
        )}
        <Button label="Cancel" variant="ghost" size="sm" onClick={() => setEdit(null)} />
      </HStack>
      {note ? (
        <Text size="sm" color="secondary" role="status">
          {note}
        </Text>
      ) : null}
    </VStack>
  ) : null;
  const templatePick = templates.length > 1 ? (
              <Selector
                label="Template"
                isLabelHidden
                size="sm"
                variant="secondary"
                value={pick}
                onChange={(v) => setPick(String(v))}
                options={templates.map((t) => ({ value: t.id, label: t.name }))}
              />
            ) : null;

  if (line) {
    const state = !got
      ? (note ?? "Loading")
      : !c
        ? "Not started"
        : c.signed
          ? `Signed ${dayLabel(c.signed.at)}`
          : c.sentAt
            ? `Sent ${dayLabel(c.sentAt)}, not signed`
            : "Prepared, not sent";
    const openSheet = () => setEdit({ to: c!.to, text: c!.text });
    return (
      <>
        <div className="jgl-ln">
          <span>Contract</span>
          <b>{state}</b>
          {!got ? null : !c ? (
            <>
              {templatePick}
              <Pill label="Prepare" onClick={make} />
            </>
          ) : c.signed ? (
            <Pill label="Details" aria-expanded={details} onClick={() => setDetails(!details)} />
          ) : edit ? null : (
            <>
              <Pill label="Edit" onClick={openSheet} />
              {c.sentAt ? (
                got.url ? (
                  <Pill label={waits ? "Copy link after their yes" : "Copy link"} isDisabled={waits} onClick={copyLink} />
                ) : null
              ) : waits ? (
                <Pill label="Send after their yes" isDisabled />
              ) : (
                // Opens the sheet: what goes out is read once more, and its own Send sends.
                <Pill label="Send" className="jgl-go" onClick={openSheet} />
              )}
              {c.sentAt ? null : <Pill label="Delete draft" onClick={remove} />}
            </>
          )}
        </div>
        {got && (edit || (c?.signed && details)) ? (
          <div className="jgl-sheet">{sheet}</div>
        ) : got && (note || (!c && noTemplates)) ? (
          <div className="jgl-sheet">
            <Text size="sm" color="secondary" role="status">
              {note ?? "Contract templates did not load."}
            </Text>
          </div>
        ) : null}
      </>
    );
  }

  if (!got)
    return note ? (
      <Text size="sm" color="secondary">
        {note}
      </Text>
    ) : null;

  if (sheet) return sheet;

  return (
    <VStack gap={2}>
      {c ? (
        <Text>
          {c.sentAt
            ? `Sent ${stampPT(c.sentAt)}, not signed yet`
            : waits
              ? "Draft, not sent. Send it after they say yes."
              : "Draft, not sent"}
        </Text>
      ) : null}
      <HStack gap={2} wrap="wrap" vAlign="center">
        {c ? (
          <>
            <Button label="Edit" variant="secondary" size="sm" onClick={() => setEdit({ to: c.to, text: c.text })} />
            {c.sentAt && got.url ? (
              <Button
                label={waits ? "Copying the link waits for their yes" : "Copy link"}
                variant="ghost"
                size="sm"
                isDisabled={waits}
                onClick={copyLink}
              />
            ) : null}
            {c.sentAt ? null : <Button label="Delete draft" variant="ghost" size="sm" onClick={remove} />}
          </>
        ) : (
          <>
            {templatePick}
            <Button label="Make contract" variant="secondary" size="sm" onClick={make} />
          </>
        )}
      </HStack>
      {!c && noTemplates ? (
        <Text size="sm" color="secondary">
          Contract templates did not load.
        </Text>
      ) : null}
      {note ? (
        <Text size="sm" color="secondary" role="status">
          {note}
        </Text>
      ) : null}
    </VStack>
  );
}

/** Settings, Contracts: the templates, plain text with fields. */
export function ContractTemplatesDesk() {
  const [list, setList] = React.useState<ContractTemplate[] | null>(null);
  const [note, setNote] = React.useState<string | null>(null);
  React.useEffect(() => {
    api<{ templates: ContractTemplate[] }>({ path: "?templates" })
      .then((o) => setList(o.templates))
      .catch((e: unknown) => setNote(errorText(e)));
  }, []);
  const edit = (i: number, k: keyof ContractTemplate) => (v: string) => setList(list!.map((t, j) => (j === i ? { ...t, [k]: v } : t)));
  const save = () =>
    api<{ templates: ContractTemplate[] }>({ method: "PUT", body: JSON.stringify({ templates: list }) })
      .then((o) => {
        setList(o.templates);
        setNote("Saved.");
      })
      .catch((e: unknown) => setNote(errorText(e)));
  return (
    <VStack gap={4}>
      <Heading level={2}>Contracts</Heading>
      <Text color="secondary">{"{client}, {today}, {date}, {location}, {due} and {usage} fill in from the lead. {rate}, {fee}, {deposit}, {photos}, {length} and {delivery} come from Rates."}</Text>
      {(list ?? []).map((t, i) => (
        <Card key={t.id + i} padding={4}>
          <VStack gap={3}>
            <TextInput label="Name" value={t.name} onChange={edit(i, "name")} />
            <TextArea label="Contract" value={t.body} onChange={edit(i, "body")} rows={12} />
            <HStack>
              <Button label="Remove" variant="ghost" size="sm" onClick={() => setList(list!.filter((_, j) => j !== i))} />
            </HStack>
          </VStack>
        </Card>
      ))}
      {list ? (
        <HStack gap={2}>
          <Button
            label="Add a contract"
            variant="secondary"
            onClick={() =>
              setList([...list, { id: `c${Date.now()}`, name: "New contract", body: "Between Julian Gigola and {client}.\n\n" }])
            }
          />
          <Button label="Save contracts" variant="primary" onClick={save} />
        </HStack>
      ) : null}
      {note ? (
        <Text type="code" size="sm" color="secondary" role="status">
          {note}
        </Text>
      ) : null}
    </VStack>
  );
}
