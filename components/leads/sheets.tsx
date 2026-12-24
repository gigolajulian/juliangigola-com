"use client";

/* ── the phone's bottom sheets (lib/flags/leadsios.ts) ────────────
 * Move stage, Reply, Call and New lead rise from the bottom and close by pulling their top down (Astryx BottomSheet owns
 * the spring and the drag). One host holds the one that is open; a row, the peek's menu or the lead page asks for it
 * with a `SheetReq`. Move stage sends the PATCH the board's drag sends, Reply is the compose sheet (it saves a Gmail draft
 * and sends only after its undo window), Call lists the numbers the lead has, New lead is the new-lead form.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { VStack } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { Heading, Text } from "@astryxdesign/core/Text";
import { ComposeSheet } from "@/components/leads/compose";
import { NewLeadDesk } from "@/components/leads/new-lead";
import { refreshMail } from "@/components/leads/mail-state";
import type { DeskMail } from "@/components/leads/reply";
import { deskCall } from "@/lib/leads/lead-desk";
import { mailable, type Template } from "@/lib/leads/lead-crm";
import { STAGES, type Lead, type LeadSummary, type Outcome, type Stage } from "@/lib/leads/leads";
import { LEAD_RULES } from "@/lib/flags/leadrules";

export type SheetReq = { kind: "move" | "reply" | "call"; lead: LeadSummary } | { kind: "new" } | null;

/** The whole lead (the list's summary has no phone and no mail ids), once the sheet that needs it opens. */
function useFullLead(id: string | undefined) {
  const [state, setState] = React.useState<{ id?: string; lead: Lead | null } | null>(null);
  React.useEffect(() => {
    let live = true;
    deskCall<{ lead: Lead }>({ path: `?id=${encodeURIComponent(id ?? "")}` })
      .then((o) => live && setState({ id, lead: o.lead }))
      .catch(() => live && setState({ id, lead: null }));
    return () => {
      live = false;
    };
  }, [id]);
  return state?.id === id ? state : null;
}

const Head = ({ children }: { children: React.ReactNode }) => (
  <Heading level={2} weight="bold">
    {children}
  </Heading>
);

/** The two ways a lead ends, in his words. */
export const ENDS: [Outcome, string][] = [
  ["lost", "They said no"],
  ["declined", "I said no"],
];

/** Every stage, the current one marked; a pick sends the stage PATCH. Under lib/flags/leadrules.ts Lost is not a stage:
    who said no is picked under the list, and a stage picked on a closed lead opens it again. */
function MoveSheet({
  lead,
  close,
  move,
  end,
}: {
  lead: LeadSummary;
  close: () => void;
  move: (l: LeadSummary, stage: Stage) => void;
  end?: (l: LeadSummary, outcome: Outcome) => void;
}) {
  const now = <Text type="code" size="xsm" color="secondary">Now</Text>;
  return (
    <BottomSheet isOpen onOpenChange={(o) => !o && close()} label="Move stage" height="capped">
      <VStack gap={3}>
        <VStack gap={0.5}>
          <Head>Move stage</Head>
          <Text type="body" size="sm" color="secondary" maxLines={1}>
            {lead.name || lead.email}
          </Text>
        </VStack>
        <List hasDividers>
          {STAGES.filter((s) => !LEAD_RULES || s !== "Lost" || lead.stage === "Lost").map((s) => {
            const here = s === lead.stage && !lead.outcome;
            return (
              <ListItem
                key={s}
                label={s}
                isSelected={here}
                endContent={here ? now : undefined}
                onClick={() => {
                  if (!here) move(lead, s);
                  close();
                }}
              />
            );
          })}
          {LEAD_RULES && lead.stage !== "Lost"
            ? ENDS.map(([o, label]) => (
                <ListItem
                  key={o}
                  label={label}
                  isSelected={o === lead.outcome}
                  endContent={o === lead.outcome ? now : undefined}
                  onClick={() => {
                    if (o !== lead.outcome) end?.(lead, o);
                    close();
                  }}
                />
              ))
            : null}
        </List>
      </VStack>
    </BottomSheet>
  );
}

/** The number to ring or text, and the address, from the full lead; a lead added by phone keeps its number in its address. */
function CallSheet({ lead, close }: { lead: LeadSummary; close: () => void }) {
  const full = useFullLead(lead.id);
  const first = lead.name?.split(" ")[0] || "them";
  const phone = full?.lead?.phone || (lead.email.startsWith("tel:") ? lead.email.slice(4) : "");
  const digits = phone.replace(/[^\d+]/g, "");
  return (
    <BottomSheet isOpen onOpenChange={(o) => !o && close()} label={`Call ${first}`} height="hug">
      <VStack gap={3}>
        <Head>{`Call ${first}`}</Head>
        {full === null ? (
          <Text type="supporting" color="secondary">
            Loading the number
          </Text>
        ) : phone ? (
          <List hasDividers>
            <ListItem label={phone} description="Call" href={`tel:${digits}`} onClick={close} />
            <ListItem label={`Text ${first}`} href={`sms:${digits}`} onClick={close} />
          </List>
        ) : (
          <Text type="supporting" color="secondary">
            No number on this lead yet. Add one on the lead page.
          </Text>
        )}
      </VStack>
    </BottomSheet>
  );
}

/**
 * Reply: the lead's Mail draft when the reply desk holds one (the lead page's Write reply does the same), else the compose sheet.
 * It opens once the full lead is in, so the reply lands in their thread.
 */
function ReplySheet({
  lead,
  close,
  templates,
  draft,
  openDraft,
}: {
  lead: LeadSummary;
  close: () => void;
  templates: Template[];
  draft?: DeskMail | null;
  openDraft: (id: string) => void;
}) {
  const full = useFullLead(lead.id);
  const first = lead.name?.split(" ")[0] || "there";
  React.useEffect(() => {
    if (draft) {
      openDraft(draft.id);
      close();
    }
  }, [draft, openDraft, close]);
  if (draft) return null;
  if (!mailable(lead.email))
    return (
      <BottomSheet isOpen onOpenChange={(o) => !o && close()} label="Reply" height="hug">
        <VStack gap={3}>
          <Head>Reply</Head>
          <Text type="supporting" color="secondary">
            {`${first} has no email address. Text or call from the lead page.`}
          </Text>
        </VStack>
      </BottomSheet>
    );
  if (!full) return null;
  const replyTo = full.lead?.events.findLast((e) => e.kind === "wrote")?.ref;
  return (
    <ComposeSheet
      sheet
      isOpen
      onOpenChange={(o) => !o && close()}
      lead={lead}
      templates={templates}
      start={{ subject: `Re: your ${lead.kind ?? "shoot"} inquiry`, text: `Hi ${first},\n\n` }}
      replyTo={replyTo}
      onSent={() => refreshMail()}
    />
  );
}

export function LeadSheets({
  req,
  close,
  leads,
  templates,
  draftOf,
  openDraft,
  move,
  end,
  added,
  openLead,
}: {
  req: SheetReq;
  close: () => void;
  leads: LeadSummary[];
  templates: Template[];
  /** The Mail tab's draft for a lead. */
  draftOf: (l: LeadSummary) => DeskMail | null | undefined;
  openDraft: (id: string) => void;
  /** Sends the stage PATCH (the desk's `act`). */
  move: (l: LeadSummary, stage: Stage) => void;
  /** Sends the outcome PATCH: who said no. */
  end?: (l: LeadSummary, outcome: Outcome) => void;
  added: (id: string, l: Lead) => void;
  openLead: (l: LeadSummary) => void;
}) {
  if (!req) return null;
  const key = req.kind === "new" ? "new" : `${req.kind}:${req.lead.id}`;
  if (req.kind === "move") return <MoveSheet key={key} lead={req.lead} close={close} move={move} end={end} />;
  if (req.kind === "call") return <CallSheet key={key} lead={req.lead} close={close} />;
  if (req.kind === "reply")
    return <ReplySheet key={key} lead={req.lead} close={close} templates={templates} draft={draftOf(req.lead)} openDraft={openDraft} />;
  return (
    <BottomSheet key={key} isOpen onOpenChange={(o) => !o && close()} label="New lead" height="tall">
      <NewLeadDesk
        leads={leads}
        size="phone"
        done={(id, l) => {
          close();
          added(id, l);
        }}
        open={(l) => {
          close();
          openLead(l);
        }}
        cancel={close}
      />
    </BottomSheet>
  );
}
