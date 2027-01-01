"use client";

/* ── contracts in the desk ────────────────────────────────────────
 * Contracts in Leads. On a lead: pick a
 * template, the text fills from the lead, edit it, Send (mail) or Copy
 * link. Where a yes is asked for (`yesAsked`) both wait for a yes to the quote. Signed: who and when, and the signed copy to download.
 * A second signer (a model) is added in the sheet: they get their own link, and Details lists each signer while one waits. In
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
import { contractUrl, doneAt, isComplete, isLocked, signersOf, type Contract, type ContractTemplate } from "@/lib/contracts/contract";

/** The sheet's fields: the client, the words, and a second signer (null: none). */
type Edit = Pick<Contract, "to" | "text"> & { second: { name: string; email: string; role: string } | null };
const editOf = (c: Contract): Edit => ({
  to: c.to,
  text: c.text,
  second: c.second ? { name: c.second.name, email: c.second.email, role: c.second.role } : null,
});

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
  const [edit, setEdit] = React.useState<Edit | null>(null);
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
  useUnsaved(edit, edit && c ? editOf(c) : edit);
  const shown = (o: Got) => {
    setGot(o);
    setEdit(null);
  };
  const make = () =>
    api<Got>({ method: "POST", body: JSON.stringify({ lead: leadId, template: pick }) })
      .then((o) => {
        setGot(o);
        setEdit(editOf(o.contract!));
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
  const copyLink = async (theirs = false) => {
    let url = theirs ? contractUrl(c!.second!.token) : got!.url!;
    try {
      if (yesAsked()) ({ url } = await api<{ url: string }>({ path: `?link=${c!.id}${theirs ? "&as=second" : ""}` }));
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
        setNote(
          o.error ??
            (send === "mail"
              ? `Sent to ${[o.contract?.to.email, o.contract?.second?.email].filter(Boolean).join(" and ")}.`
              : send === "link"
                ? o.contract?.second
                  ? `Link copied. Copy ${o.contract.second.name}'s own link from Details.`
                  : "Link copied."
                : o.contract?.sentAt && o.contract.second && o.contract.second.token !== c.second?.token
                  ? `Saved. ${o.contract.second.name} has a new link: the old one no longer works. Send or copy it from Details.`
                  : "Saved."),
        );
      })
      .catch((e: unknown) => setNote(errorText(e)));
  };
  const voidIt = () =>
    window.confirm(
      `Void this contract? Both links stop working, and ${signersOf(c!)
        .filter((x) => x.signed)
        .map((x) => x.name)
        .join(" and ")} gets an email that it was cancelled. Then make a new one.`,
    ) &&
    api<Got & { mailed?: boolean }>({ method: "PATCH", body: JSON.stringify({ id: c!.id, void: true }) })
      .then((o) => {
        shown(o);
        if (o.lead) changed(o.lead);
        setNote(o.mailed === false ? "Voided. The cancel email did not go out: tell them yourself." : "Voided. Make a new contract below.");
      })
      .catch((e: unknown) => setNote(errorText(e)));
  const resend = () =>
    api<Got>({ method: "PATCH", body: JSON.stringify({ id: c!.id, resend: "second" }) })
      .then(() => setNote(`Sent to ${c!.second!.email}.`))
      .catch((e: unknown) => setNote(errorText(e)));

  // The signed copy, or the words while they are edited: the block turns into it, and the line opens it under itself.
  const set = (k: keyof Contract["to"]) => (v: string) => setEdit((x) => x && { ...x, to: { ...x.to, [k]: v } });
  const setSecond = (k: "name" | "email" | "role") => (v: string) => setEdit((x) => x && x.second && { ...x, second: { ...x.second, [k]: v } });
  const done = !!c && isComplete(c);
  const hash = c?.signed?.hash ?? c?.second?.signed?.hash;
  const sheet = c && isLocked(c) ? (
    <VStack gap={2}>
      {c.second ? (
        signersOf(c).map((x) => (
          <HStack key={x.slot} gap={2} wrap="wrap" vAlign="center">
            <Text>
              {x.name}, {x.role}:{" "}
              {x.signed
                ? `signed ${stampPT(x.signed.at)}`
                : x.slot === "second" && c.second!.resign
                  ? `signed an older version ${stampPT(c.second!.resign)}, needs to sign the new text`
                  : "waiting"}
            </Text>
            {!x.signed && c.sentAt ? (
              <>
                <Button label="Copy link" variant="ghost" size="sm" isDisabled={waits} onClick={() => copyLink(x.slot === "second")} />
                {x.slot === "second" && c.second!.email ? (
                  <Button label="Send again" variant="ghost" size="sm" isDisabled={waits} onClick={resend} />
                ) : null}
              </>
            ) : null}
          </HStack>
        ))
      ) : (
        <Text>
          Signed by {c.signed!.name}, {stampPT(c.signed!.at)}
        </Text>
      )}
      <Text type="code" size="xsm" color="secondary">
        SHA-256 {hash?.slice(0, 16)}
      </Text>
      <HStack gap={2} wrap="wrap">
        <Button
          label={done ? "Download signed copy" : "Download copy so far"}
          variant="secondary"
          size="sm"
          onClick={() => downloadCopy(c).catch((e: unknown) => setNote(errorText(e)))}
        />
        {got?.url ? <Button label="Open" variant="ghost" size="sm" onClick={() => open(got!.url!, "_blank", "noreferrer")} /> : null}
        {done ? <Button label="New contract" variant="ghost" size="sm" onClick={make} /> : null}
        {!done && c.second ? <Button label="Void contract" variant="ghost" size="sm" isDisabled={waits} onClick={voidIt} /> : null}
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
      {edit.second ? (
        <VStack gap={2}>
          <Text weight="semibold">Second signer</Text>
          <TextInput label="Name" value={edit.second.name} onChange={setSecond("name")} />
          <TextInput label="Email, optional" value={edit.second.email} onChange={setSecond("email")} />
          <TextInput label="Role" value={edit.second.role} onChange={setSecond("role")} />
          <Text size="sm" color="secondary">
            {"Send mails each person their own link. With no email, copy their link from Details. {second} and {role} in the text become their name and role."}
          </Text>
          <HStack>
            <Button label="Remove second signer" variant="ghost" size="sm" onClick={() => setEdit({ ...edit, second: null })} />
          </HStack>
        </VStack>
      ) : (
        <HStack>
          <Button
            label="Add a second signer"
            variant="ghost"
            size="sm"
            onClick={() => setEdit({ ...edit, second: { name: "", email: "", role: "Model" } })}
          />
        </HStack>
      )}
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
        : done
          ? `Signed ${dayLabel(doneAt(c)!)}`
          : isLocked(c)
            ? `Sent ${dayLabel(c.sentAt!)}, signed 1 of 2`
            : c.sentAt
            ? `Sent ${dayLabel(c.sentAt)}, not signed`
            : "Prepared, not sent";
    const openSheet = () => setEdit(editOf(c!));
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
          ) : isLocked(c) ? (
            <Pill label="Details" aria-expanded={details} onClick={() => setDetails(!details)} />
          ) : edit ? null : (
            <>
              <Pill label="Edit" onClick={openSheet} />
              {c.sentAt ? (
                got.url ? (
                  <Pill label={waits ? "Copy link after their yes" : "Copy link"} isDisabled={waits} onClick={() => copyLink()} />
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
        {got && (edit || (c && isLocked(c) && details)) ? (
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
            <Button label="Edit" variant="secondary" size="sm" onClick={() => setEdit(editOf(c))} />
            {c.sentAt && got.url ? (
              <Button
                label={waits ? "Copying the link waits for their yes" : "Copy link"}
                variant="ghost"
                size="sm"
                isDisabled={waits}
                onClick={() => copyLink()}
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
