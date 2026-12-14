"use client";

/* ── Contacts: everyone on the desk, by what they do ─────────────
 * Search, city and sort over a row of role chips; the person on the right
 * (on a phone the person pushes over the list, as Mail does). Every edit
 * POSTs to /api/leads/contacts and the row is replaced by what comes back.
 * Hidden people stay out until "Show hidden" is on.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { List, ListItem } from "@astryxdesign/core/List";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Selector } from "@astryxdesign/core/Selector";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { glyph } from "@/components/desk/chrome";
import { Page } from "@/components/leads/lists";
import { ago, deskCall, type Size } from "@/lib/leads/lead-desk";
import { ROLES, ROLE_LABEL, type Contact, type Role } from "@/lib/leads/reply/contacts";
import { errorText } from "@/lib/utils";

const CloseGlyph = glyph(<path d="M6 6l12 12M18 6L6 18" />);

type Sort = "last" | "first" | "name";
const SORTS: { value: Sort; label: string }[] = [
  { value: "last", label: "Last contact" },
  { value: "first", label: "First contact" },
  { value: "name", label: "Name" },
];
const ROLE_OPTIONS = ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }));

const since = (t: number) => ago(new Date(t).toISOString());
const month = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", year: "numeric" });
/** An @handle goes to Instagram, anything else is a bare host and path. */
const hrefOf = (link: string) => (link.startsWith("@") ? `https://instagram.com/${encodeURIComponent(link.slice(1))}` : `https://${link}`);
const haystack = (c: Contact) => [c.name, c.email, ...c.links, c.what, c.notes, ...c.tags].join(" ").toLowerCase();
const byName = (c: Contact) => c.name || c.email;

/** An AI guess draws as a dashed outline, a role he set as a solid badge. */
function RoleBadge({ c }: { c: Contact }) {
  return (
    <Badge
      label={ROLE_LABEL[c.role]}
      variant="neutral"
      style={c.roleBy === "ai" ? { background: "transparent", boxShadow: "inset 0 0 0 1px var(--color-border)", border: "1px dashed var(--color-border)" } : undefined}
    />
  );
}

const kvStyle: React.CSSProperties = { display: "grid", gridTemplateColumns: "7.5em minmax(0, 1fr)", gap: "10px 10px", alignItems: "center" };
function Pair({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <>
      <Text type="code" size="xsm" color="secondary">
        {k}
      </Text>
      <div style={{ overflowWrap: "anywhere" }}>{children}</div>
    </>
  );
}

/** Notes, city and tags keep what he is typing, so the person is keyed: another person starts fresh. */
function Detail({
  c,
  size,
  save,
  back,
  open,
  note,
  copy,
}: {
  c: Contact;
  size: Size;
  save: (patch: { role?: Role; city?: string; notes?: string; tags?: string[]; hidden?: boolean }) => void;
  back: () => void;
  open: (id: string) => void;
  note: string | null;
  copy: () => void;
}) {
  const phone = size === "phone";
  const btn = phone ? "lg" : "md";
  const [city, setCity] = React.useState(c.city);
  const [notes, setNotes] = React.useState(c.notes);
  const [tag, setTag] = React.useState("");
  const addTag = () => {
    const t = tag.trim();
    if (!t || c.tags.includes(t)) return setTag("");
    setTag("");
    save({ tags: [...c.tags, t] });
  };
  return (
    <VStack gap={4}>
      {phone ? (
        <HStack>
          <Button label="All contacts" variant="ghost" size="lg" onClick={back} />
        </HStack>
      ) : null}
      <VStack gap={1}>
        <Heading level={2} weight="bold">
          {byName(c)}
        </Heading>
        {c.what ? (
          <Text type="body" size="sm" color="secondary">
            {c.what}
          </Text>
        ) : null}
      </VStack>
      <div style={kvStyle}>
        <Pair k="Role">
          <VStack gap={1}>
            <Selector
              label="Role"
              isLabelHidden
              size={phone ? "lg" : "sm"}
              value={c.role}
              options={ROLE_OPTIONS}
              onChange={(v) => v !== c.role && save({ role: v as Role })}
            />
            {c.roleBy === "ai" ? (
              <Text type="supporting" size="sm" color="secondary">
                AI guess. Pick one to make it yours.
              </Text>
            ) : null}
          </VStack>
        </Pair>
        <Pair k="City">
          <TextInput
            label="City"
            isLabelHidden
            size={phone ? "lg" : "sm"}
            value={city}
            onChange={setCity}
            placeholder="Unknown"
            onEnter={() => city.trim() !== c.city && save({ city: city.trim() })}
            onBlur={() => city.trim() !== c.city && save({ city: city.trim() })}
          />
        </Pair>
        {c.links.length ? (
          <Pair k="Links">
            <VStack gap={1}>
              {c.links.map((l) => (
                <a
                  key={l}
                  href={hrefOf(l)}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: "var(--color-text-accent)", textDecoration: "none", minHeight: phone ? 44 : undefined, display: "inline-flex", alignItems: "center" }}
                >
                  {l}
                </a>
              ))}
            </VStack>
          </Pair>
        ) : null}
        <Pair k="Email">
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text type="code" size="sm">
              {c.email}
            </Text>
            <Button label="Copy" variant="ghost" size={phone ? "lg" : "sm"} onClick={copy} />
          </HStack>
        </Pair>
        <Pair k="First wrote">
          <Text type="body" size="sm">
            {month(c.first)}
          </Text>
        </Pair>
        <Pair k="Last contact">
          <Text type="body" size="sm">
            {`${c.lastIn ? "They wrote" : "You wrote"} ${since(c.last)} ago · ${c.mail} mail`}
          </Text>
        </Pair>
      </div>

      <VStack gap={2}>
        <Text type="code" size="xsm" color="secondary">
          Tags
        </Text>
        <HStack gap={2} vAlign="center" wrap="wrap">
          {c.tags.map((t) => (
            <HStack key={t} gap={1} vAlign="center">
              <Badge label={t} variant="neutral" />
              <IconButton
                label={`Remove tag ${t}`}
                variant="ghost"
                size={phone ? "lg" : "sm"}
                icon={<Icon icon={CloseGlyph} />}
                onClick={() => save({ tags: c.tags.filter((x) => x !== t) })}
              />
            </HStack>
          ))}
        </HStack>
        <HStack gap={2} vAlign="center">
          <StackItem size="fill">
            <TextInput label="New tag" isLabelHidden size={phone ? "lg" : "sm"} value={tag} onChange={setTag} placeholder="Add a tag" onEnter={addTag} />
          </StackItem>
          <Button label="Add tag" variant="secondary" size={phone ? "lg" : "sm"} isDisabled={!tag.trim()} onClick={addTag} />
        </HStack>
      </VStack>

      <TextArea
        label="Notes"
        description="Only you see these. Saved when you leave the box."
        value={notes}
        onChange={setNotes}
        onBlur={() => notes !== c.notes && save({ notes })}
        rows={4}
        placeholder="Worked well on set, fast, bring them back"
      />

      <HStack gap={2} vAlign="center" wrap="wrap">
        {c.lead ? <Button label="Open lead" variant="primary" size={btn} onClick={() => open(c.lead!)} /> : null}
        <Button label="Copy email" variant="secondary" size={btn} onClick={copy} />
        <Button label={c.hidden ? "Show" : "Hide"} variant="ghost" size={btn} onClick={() => save({ hidden: !c.hidden })} />
      </HStack>
      {note ? (
        <Text type="body" size="sm" color="secondary" role="status">
          {note}
        </Text>
      ) : null}
    </VStack>
  );
}

export function ContactsDesk({
  contacts,
  setContacts,
  top,
  size,
  open,
}: {
  contacts: Contact[];
  setContacts: React.Dispatch<React.SetStateAction<Contact[] | null>>;
  top?: React.ReactNode;
  size: Size;
  open: (leadId: string) => void;
}) {
  const [q, setQ] = React.useState("");
  const [city, setCity] = React.useState("");
  const [sort, setSort] = React.useState<Sort>("last");
  const [role, setRole] = React.useState<Role | "all">("all");
  const [hidden, setHidden] = React.useState(false);
  const [pick, setPick] = React.useState<string | null>(null);
  const [note, setNote] = React.useState<string | null>(null);
  const phone = size === "phone";

  const visible = contacts.filter((c) => hidden || !c.hidden);
  const cities = [...new Set(visible.map((c) => c.city).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const inCity = visible.filter((c) => !city || c.city === city);
  const chips: [Role | "all", string, number][] = [
    ["all", "Everyone", inCity.length],
    ...ROLES.map((r): [Role, string, number] => [r, ROLE_LABEL[r], inCity.filter((c) => c.role === r).length]).filter((x) => x[2]),
  ];
  // A role that has no one left in this city falls back to everyone, so the chip row never selects nothing.
  const on = chips.some(([k]) => k === role) ? role : "all";
  const words = q.trim().toLowerCase();
  const rows = inCity
    .filter((c) => (on === "all" || c.role === on) && (!words || haystack(c).includes(words)))
    .sort((a, b) => (sort === "name" ? byName(a).localeCompare(byName(b)) : sort === "first" ? a.first - b.first : b.last - a.last));

  // On a wide screen the first person is open until another is picked.
  const current = (pick && rows.find((c) => c.person === pick)) || (!phone ? rows[0] : undefined) || null;

  const save = (c: Contact, patch: { role?: Role; city?: string; notes?: string; tags?: string[]; hidden?: boolean }) => {
    setNote(null);
    deskCall<{ contact: Contact }>({ path: "/contacts", method: "POST", body: JSON.stringify({ person: c.person, ...patch }) }).then(
      (o) => setContacts((cs) => cs?.map((x) => (x.person === o.contact.person ? o.contact : x)) ?? null),
      (e: unknown) => setNote(errorText(e)),
    );
  };
  const copy = (c: Contact) =>
    navigator.clipboard.writeText(c.email).then(
      () => setNote("Email copied."),
      () => setNote("Could not copy. Select the address instead."),
    );

  const field = phone ? "lg" : "sm";
  const filters = (
    <VStack gap={3}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <StackItem size="fill">
          <TextInput label="Search contacts" isLabelHidden size={field} value={q} onChange={setQ} placeholder="Name, email, link, note, tag" />
        </StackItem>
        <Selector
          label="City"
          isLabelHidden
          size={field}
          value={city}
          options={[{ value: "", label: "Any city" }, ...cities.map((c) => ({ value: c, label: c }))]}
          onChange={setCity}
        />
        <Selector label="Sort" isLabelHidden size={field} value={sort} options={SORTS} onChange={(v) => setSort(v as Sort)} />
      </HStack>
      <div role="group" aria-label="Role" style={{ display: "flex", gap: 6, overflowX: "auto", paddingBlockEnd: 4, scrollbarWidth: "none" }}>
        {chips.map(([k, label, n]) => (
          <div key={k} style={{ flex: "none" }}>
            <ToggleButton label={`${label} ${n}`} size={phone ? "lg" : "sm"} isPressed={on === k} onPressedChange={() => setRole(k)} />
          </div>
        ))}
        <div style={{ flex: "none" }}>
          <ToggleButton label="Show hidden" size={phone ? "lg" : "sm"} isPressed={hidden} onPressedChange={setHidden} />
        </div>
      </div>
    </VStack>
  );

  const list = rows.length ? (
    <List hasDividers>
      {rows.map((c) => (
        <ListItem
          key={c.person}
          align="first-line"
          isSelected={c.person === current?.person}
          onClick={() => {
            setPick(c.person);
            setNote(null);
          }}
          label={
            <HStack gap={2} vAlign="center">
              <StackItem size="fill">
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Text type="large" weight="semibold" maxLines={1}>
                    {byName(c)}
                  </Text>
                  <RoleBadge c={c} />
                  {c.hidden ? <Badge label="Hidden" variant="neutral" /> : null}
                </HStack>
              </StackItem>
              <Text type="code" size="xsm" color={c.lastIn ? "accent" : "secondary"}>
                {`${c.lastIn ? "they wrote" : "you wrote"} · ${since(c.last)}`}
              </Text>
            </HStack>
          }
          description={
            <HStack gap={2} vAlign="center">
              <StackItem size="fill">
                <Text type="body" size="sm" color="secondary" maxLines={1}>
                  {[c.city, c.links[0]].filter(Boolean).join(" · ") || c.what}
                </Text>
              </StackItem>
              <Text type="code" size="xsm" color="secondary">
                {`${c.mail} mail`}
              </Text>
            </HStack>
          }
        />
      ))}
    </List>
  ) : (
    <Text color="secondary">No one fits. Try another role or city.</Text>
  );

  const pane = current ? (
    <Detail key={current.person} c={current} size={size} save={(p) => save(current, p)} back={() => setPick(null)} open={open} note={note} copy={() => copy(current)} />
  ) : (
    <Text color="secondary">Pick a person.</Text>
  );

  return (
    <Page eyebrow={`${visible.length} PEOPLE`} title="Contacts">
      {top}
      {phone && current ? (
        pane
      ) : (
        <>
          {filters}
          {phone ? (
            list
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "minmax(260px, 1fr) minmax(280px, 360px)", gap: 24, alignItems: "start" }}>
              {list}
              {pane}
            </div>
          )}
        </>
      )}
    </Page>
  );
}
