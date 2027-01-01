"use client";

/* ── Hours, Templates and This device on Astryx ───────────────────
 * Booking hours, the saved replies, and this device (push, import from the
 * Inbox, sign out, Export CSV). Endpoints:
 * /api/booking/hours GET and PUT, /api/leads/templates PUT, /api/leads/push,
 * /api/leads/import/inbox and /import/stripe POST `{ dry }`, /import/dm POST `{ dry, items }`, GET /api/leads/csv.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { HStack, VStack, StackItem, Card } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Divider } from "@astryxdesign/core/Divider";
import { FileInput } from "@astryxdesign/core/FileInput";
import { SW_URL, swScope } from "@/components/leads/setup";
import { ContractTemplatesDesk } from "@/components/leads/contract";
import { deskCall, ymdPT } from "@/lib/leads/lead-desk";
import { FailedRetry, LoadingRows } from "@/components/leads/states";
import { adminBlob, adminCall } from "@/lib/admin/admin-call";
import { localSet } from "@/lib/storage";
import { canVibrate, hapticEnv, switchTick, tick, type HapticEnv, type SwitchResult } from "@/lib/haptic";
import type { Template } from "@/lib/leads/lead-crm";
import type { Hours, Window } from "@/lib/booking/rules";
import type { Stage } from "@/lib/leads/leads";

import { byCodeUnit, errorText, fromB64url } from "@/lib/utils";
import { clockLabel } from "@/lib/booking/clock";
import { Page } from "@/components/leads/lists";

const PUSH_FLAG = "jg-leads-push";
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const TIMES = Array.from({ length: 33 }, (_, i) => 360 + i * 30);
const TIME_OPTS = TIMES.map((t) => ({ value: String(t), label: clockLabel(t) }));
const DEFAULT_WINDOW: Window = [600, 1140];
const dateLabel = (d: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(
    new Date(`${d}T00:00:00Z`),
  );

function Times({ w, set, label }: { w: Window; set: (w: Window) => void; label: string }) {
  return (
    <HStack gap={2} vAlign="center">
      <Selector
        label={`${label}, first start`}
        isLabelHidden
        size="sm"
        value={String(w[0])}
        options={TIME_OPTS}
        onChange={(v) => set([+v, Math.max(+v, w[1])])}
      />
      <Text type="code" size="sm" color="secondary">
        to
      </Text>
      <Selector
        label={`${label}, last start`}
        isLabelHidden
        size="sm"
        value={String(w[1])}
        options={TIME_OPTS}
        onChange={(v) => set([Math.min(w[0], +v), +v])}
      />
    </HStack>
  );
}

export function HoursDesk() {
  const [hours, setHours] = React.useState<Hours | null>(null);
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [pick, setPick] = React.useState("");
  const call = React.useCallback(async (init?: RequestInit) => {
    const lock = "Could not reach the booking lock.";
    const { hours } = await adminCall<{ hours?: Hours }>("/api/booking/hours", init, lock);
    if (!hours) throw new Error(lock);
    return hours;
  }, []);
  const [failed, setFailed] = React.useState(false);
  const load = React.useCallback(() => {
    call().then(setHours, () => setFailed(true));
  }, [call]);
  React.useEffect(load, [load]);

  if (!hours)
    return (
      <Page gap={6} maxWidth={640} meta="When people can book" title="Calendar">
        {failed ? <FailedRetry
            what="your hours"
            rows={5}
            onRetry={() => {
              setFailed(false);
              load();
            }}
          /> : <LoadingRows rows={5} kind="agenda" />}
      </Page>
    );
  const edit = (h: Hours) => {
    setHours(h);
    setNote("Not saved");
  };
  const days = Object.entries(hours.days ?? {})
    .filter(([d]) => d >= ymdPT())
    .sort(([a], [b]) => byCodeUnit(a, b));
  const save = async () => {
    setBusy(true);
    try {
      setHours(await call({ method: "PUT", body: JSON.stringify(hours) }));
      setNote("Saved. The booking page uses it now.");
    } catch (e) {
      setNote(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page gap={6} maxWidth={640} meta="When people can book" title="Calendar">
      <VStack gap={2}>
        <Heading level={2}>Every week, Pacific</Heading>
        {[3, 4, 5, 6, 0, 1, 2].map((i) => {
          const w = hours.week[i];
          const set = (x: Window | null) => edit({ ...hours, week: hours.week.map((y, j) => (j === i ? x : y)) });
          return (
            <HStack key={i} gap={3} vAlign="center" wrap="wrap">
              <StackItem size="fill">
                <Switch label={DAYS[i]} value={!!w} onChange={(on) => set(on ? DEFAULT_WINDOW : null)} />
              </StackItem>
              {w ? (
                <Times w={w} set={set} label={DAYS[i]} />
              ) : (
                <Text type="code" size="sm" color="secondary">
                  Closed
                </Text>
              )}
            </HStack>
          );
        })}
      </VStack>
      <Divider />
      <VStack gap={2}>
        <Heading level={2}>Single dates</Heading>
        {days.map(([d, w]) => (
          <VStack key={d} gap={1}>
            <HStack gap={2} vAlign="center">
              <StackItem size="fill">
                <Text>
                  {dateLabel(d)}
                  {w ? "" : " · Closed"}
                </Text>
              </StackItem>
              <Button
                label={w ? "Close" : "Open"}
                variant="ghost"
                size="sm"
                onClick={() => edit({ ...hours, days: { ...hours.days, [d]: w ? null : DEFAULT_WINDOW } })}
              />
              <Button
                label="Reset"
                variant="ghost"
                size="sm"
                onClick={() => edit({ ...hours, days: Object.fromEntries(days.filter(([x]) => x !== d)) })}
              />
            </HStack>
            {w ? <Times w={w} set={(x) => edit({ ...hours, days: { ...hours.days, [d]: x } })} label={dateLabel(d)} /> : null}
          </VStack>
        ))}
        <HStack gap={2} vAlign="end">
          <DateInput
            label="A date to change"
            size="sm"
            min={ymdPT() as never}
            value={(pick || undefined) as never}
            onChange={(v) => setPick(v ?? "")}
          />
          <Button
            label="Change this date"
            variant="secondary"
            size="sm"
            isDisabled={!pick}
            onClick={() => {
              const w = hours.week[new Date(`${pick}T00:00:00Z`).getUTCDay()];
              edit({ ...hours, days: { ...hours.days, [pick]: w ? null : DEFAULT_WINDOW } });
              setPick("");
            }}
          />
        </HStack>
        <Text type="supporting" color="secondary">
          A day you work turns closed; a day off opens 10 AM to 7 PM. Adjust after.
        </Text>
      </VStack>
      <HStack gap={3} vAlign="center">
        <Button label={busy ? "Saving" : "Save hours"} variant="primary" isDisabled={busy || note !== "Not saved"} onClick={save} />
        <Text type="code" size="sm" color="secondary" role="status">
          {note}
        </Text>
      </HStack>
    </Page>
  );
}

/** The saved replies. `ready`: the list is in; until then nothing here can be saved, since a save replaces the whole list. `error`: why it did not load. */
export function TemplatesDesk({
  templates,
  saved,
  ready = true,
  error,
  retry,
}: {
  templates: Template[];
  saved: (t: Template[]) => void;
  ready?: boolean;
  error?: string | null;
  retry?: () => void;
}) {
  const [list, setList] = React.useState(templates);
  const [note, setNote] = React.useState<string | null>(null);
  const edit = (i: number, k: keyof Template) => (v: string) => setList(list.map((t, j) => (j === i ? { ...t, [k]: v } : t)));
  const save = () =>
    deskCall<{ templates: Template[] }>({ path: "/templates", method: "PUT", body: JSON.stringify({ templates: list }) })
      .then((o) => {
        saved(o.templates);
        setList(o.templates);
        setNote("Saved.");
      })
      .catch((e: unknown) => setNote(errorText(e)));
  return (
    <Page gap={6} maxWidth={640} meta="Saved replies" title="Settings">
      <Text color="secondary">{"{first}, {name}, {kind} and {when} fill in for each lead."}</Text>
      {error ? (
        <HStack gap={3} vAlign="center">
          <Text type="code" size="sm" color="secondary" role="status">
            {error}
          </Text>
          {retry ? <Button label="Retry" variant="secondary" size="sm" onClick={retry} /> : null}
        </HStack>
      ) : null}
      {list.map((t, i) => (
        <Card key={t.id + i} padding={4}>
          <VStack gap={3}>
            <TextInput label="Name" value={t.name} onChange={edit(i, "name")} />
            <TextInput label="Subject" value={t.subject} onChange={edit(i, "subject")} />
            <TextArea label="Message" value={t.body} onChange={edit(i, "body")} rows={6} />
            <HStack>
              <Button label="Remove" variant="ghost" size="sm" onClick={() => setList(list.filter((_, j) => j !== i))} />
            </HStack>
          </VStack>
        </Card>
      ))}
      <HStack gap={2}>
        <Button
          label="Add a template"
          variant="secondary"
          isDisabled={!ready}
          onClick={() => setList([...list, { id: `t${Date.now()}`, name: "New template", subject: "", body: "Hi {first},\n\n\n\nJulian" }])}
        />
        <Button label="Save templates" variant="primary" isDisabled={!ready} onClick={save} />
      </HStack>
      {note ? (
        <Text type="code" size="sm" color="secondary" role="status">
          {note}
        </Text>
      ) : null}
      <Divider />
      <ContractTemplatesDesk />
      <Divider />
      <WaitlistTest />
    </Page>
  );
}

/** The waitlist email sent once to hello@ with sample values: a check of the real template, nothing else. */
function WaitlistTest() {
  const [note, setNote] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const send = () => {
    setBusy(true);
    setNote("Sending…");
    deskCall({ path: "/waitlist-test", method: "POST" })
      .then(() => setNote("Sent to hello@"))
      .catch((e: unknown) => setNote(errorText(e)))
      .finally(() => setBusy(false));
  };
  return (
    <VStack gap={2}>
      <Heading level={2}>Waitlist email</Heading>
      <Text color="secondary">Sends the email a waiting visitor gets, with sample details, to hello@ only. Nobody on the list is touched.</Text>
      <HStack>
        <Button label="Send test" variant="secondary" size="sm" isDisabled={busy} onClick={send} />
      </HStack>
      {note ? (
        <Text type="code" size="sm" color="secondary" role="status">
          {note}
        </Text>
      ) : null}
    </VStack>
  );
}

/** Every lead as a CSV file, through the same key as the rest of the desk. */
async function exportCsv(what: "leads" | "activity" = "leads") {
  const blob = await adminBlob(what === "activity" ? "/api/leads/csv?events" : "/api/leads/csv", "Export failed");
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: `${what}-${new Date().toISOString().slice(0, 10)}.csv` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

type Count = { people: number; added: number; updated: number; stages: Partial<Record<Stage, number>> };
type DmCount = { items: number; added: number; updated: number; same: number; skipped: number; gone: number };
type StripeCount = { payments: number; refunds: number; already: number; noEmail: number; people: number };

const yn = (b: boolean) => (b ? "yes" : "no");
/** One plain line of what the last tap did, so a phone that stays silent says why. */
function readout(r: HapticEnv & Partial<SwitchResult>) {
  const parts: string[] = [];
  if (r.label !== undefined) parts.push(`switch ${yn(r.label)}`, `click ${r.clicked ? "sent" : "not sent"}`, `flipped ${yn(!!r.checkedFlipped)}`);
  parts.push(`vibrate ${yn(r.vibrate)}`, `iOS ${r.ios ?? "no"}`, `switch attr ${yn(r.switchSupported)}`, `activation ${yn(r.activation)}`);
  return parts.join(" · ");
}

/** Plays the tick the peek uses, inside the tap, so the tap itself shows whether the switch haptic works. */
function HapticTest() {
  const [out, setOut] = React.useState<string | null>(null);
  const play = () => {
    if (canVibrate()) {
      tick();
      return setOut(readout(hapticEnv()));
    }
    setOut(readout(switchTick()));
  };
  return (
    <VStack gap={2}>
      <Heading level={2}>Haptic test</Heading>
      <HStack gap={2} vAlign="center">
        <Button label="Try" variant="ghost" size="sm" onClick={play} />
      </HStack>
      <Text type="code" size="sm" color="secondary">
        Plays the tick the peek uses, and shows what this phone did.
      </Text>
      {out ? (
        <Text type="code" size="sm" color="secondary" role="status">
          {out}
        </Text>
      ) : null}
    </VStack>
  );
}

/** `color`: the desk in color on this device (lib/flags/deskcolor.ts), and its switch. */
export function DeviceDesk({ reload, signOut, color, setColor, day, setDay }: { reload: () => void; signOut: () => void; color?: boolean; setColor?: (on: boolean) => void; /** Daylight (lib/flags/daylight.ts), offered while the color is on. */ day?: boolean; setDay?: (on: boolean) => void }) {
  // The desk renders only in the browser, so these read the page directly.
  const able = typeof navigator !== "undefined" && "serviceWorker" in navigator && "PushManager" in window;
  const [on, setOn] = React.useState<boolean | null>(null);
  const [note, setNote] = React.useState<string | null>(() =>
    able
      ? null
      : /iPhone|iPad/.test(navigator.userAgent)
        ? "Open the installed Leads app to turn these on."
        : "This browser cannot do notifications.",
  );
  const [count, setCount] = React.useState<Count | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [said, setSaid] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!able) return;
    navigator.serviceWorker
      .getRegistration(swScope())
      .then((r) => r?.pushManager.getSubscription())
      .then((s) => setOn(!!s))
      .catch(() => setOn(false));
  }, [able]);

  const turnOn = async () => {
    setNote(null);
    try {
      if ((await Notification.requestPermission()) !== "granted") return setNote("Notifications are blocked for this app in Settings.");
      const reg = await navigator.serviceWorker.register(SW_URL, { scope: swScope() });
      await navigator.serviceWorker.ready;
      const { key } = await deskCall<{ key: string }>({ path: "/push" });
      const raw = fromB64url(key);
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
      await deskCall({ path: "/push", method: "PUT", body: JSON.stringify(sub.toJSON()) });
      localSet(PUSH_FLAG, "1");
      setOn(true);
    } catch (e) {
      setNote(errorText(e));
    }
  };
  const turnOff = async () => {
    try {
      const sub = await (await navigator.serviceWorker.getRegistration(swScope()))?.pushManager.getSubscription();
      if (sub) {
        await deskCall({ path: "/push", method: "DELETE", body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setOn(false);
    } catch (e) {
      setNote(errorText(e));
    }
  };
  const sendTest = async () => {
    setNote("Sending.");
    try {
      const { devices } = await deskCall<{ devices: number }>({ path: "/push", method: "POST" });
      setNote(
        devices
          ? `Arrives in 10 seconds on ${devices} ${devices === 1 ? "device" : "devices"}. Lock the phone now: no banner shows while the app is open.`
          : "No device is subscribed. Turn notifications off and on again here.",
      );
    } catch (e) {
      setNote(errorText(e));
    }
  };
  /** Counts first (a dry run), imports only on the second press. */
  const backfill = (dry: boolean) => {
    setBusy(true);
    setSaid(null);
    deskCall<Count>({ path: "/import/inbox", method: "POST", body: JSON.stringify({ dry }) })
      .then((c) => {
        if (dry) return c.added + c.updated ? setCount(c) : setSaid("Everything in the Inbox is already here.");
        setCount(null);
        setSaid(`Imported: ${c.added} new, ${c.updated} updated.`);
        reload();
      })
      .catch((e: unknown) => setSaid(errorText(e)))
      .finally(() => setBusy(false));
  };
  const [money, setMoney] = React.useState<StripeCount | null>(null);
  const [paidSaid, setPaidSaid] = React.useState<string | null>(null);
  /** Same as the Inbox: counts first, imports on the second press. */
  const fromStripe = (dry: boolean) => {
    setBusy(true);
    setPaidSaid(null);
    deskCall<StripeCount>({ path: "/import/stripe", method: "POST", body: JSON.stringify({ dry }) })
      .then((c) => {
        if (dry) return c.payments + c.refunds ? setMoney(c) : setPaidSaid(`Every Stripe payment is already here (${c.already}).`);
        setMoney(null);
        setPaidSaid(`Imported: ${c.payments} payments, ${c.refunds} refunds.`);
        reload();
      })
      .catch((e: unknown) => setPaidSaid(errorText(e)))
      .finally(() => setBusy(false));
  };
  const [dmFile, setDmFile] = React.useState<File | null>(null);
  const [dmItems, setDmItems] = React.useState<unknown[] | null>(null);
  const [dm, setDm] = React.useState<DmCount | null>(null);
  const [dmSaid, setDmSaid] = React.useState<string | null>(null);
  /** Same again for Muse's list: counts first, imports on the second press. */
  const fromDm = (items: unknown[], dry: boolean) => {
    setBusy(true);
    setDmSaid(null);
    deskCall<DmCount>({ path: "/import/dm", method: "POST", body: JSON.stringify({ dry, items }) })
      .then((c) => {
        if (dry) return c.added + c.updated ? setDm(c) : setDmSaid(`Nothing new. ${c.same} already here, ${c.skipped + c.gone} skipped.`);
        setDm(null);
        setDmItems(null);
        setDmFile(null);
        setDmSaid(`Imported: ${c.added} new, ${c.updated} updated.`);
        reload();
      })
      .catch((e: unknown) => setDmSaid(errorText(e)))
      .finally(() => setBusy(false));
  };
  const pickDm = (file: File | null) => {
    setDmFile(file);
    setDmItems(null);
    setDm(null);
    setDmSaid(null);
    file
      ?.text()
      .then((text) => {
        const items: unknown = JSON.parse(text);
        if (!Array.isArray(items)) throw new SyntaxError("not a list");
        setDmItems(items);
        fromDm(items, true);
      })
      .catch(() => setDmSaid("That file is not JSON."));
  };
  const by = count
    ? Object.entries(count.stages)
        .map(([s, n]) => `${s} ${n}`)
        .join(", ")
    : "";

  return (
    <Page gap={6} maxWidth={640} meta="This phone or laptop" title="Settings">
      <VStack gap={2}>
        <Heading level={2}>Notifications</Heading>
        {on === null ? null : <Switch label="A new lead pings this device" value={on} onChange={(v) => (v ? turnOn() : turnOff())} />}
        {on ? (
          <HStack>
            <Button label="Send a test" variant="ghost" size="sm" onClick={sendTest} />
          </HStack>
        ) : null}
        {note ? (
          <Text type="code" size="sm" color="secondary">
            {note}
          </Text>
        ) : null}
      </VStack>
      <Divider />
      {setColor ? (
        <>
          <VStack gap={2}>
            <Heading level={2}>Look</Heading>
            <Switch label="Color on this device" value={!!color} onChange={setColor} />
            {color && setDay ? <Switch label="Daylight on this device" value={!!day} onChange={setDay} /> : null}
          </VStack>
          <Divider />
        </>
      ) : null}
      <VStack gap={2}>
        <Heading level={2}>Import from the Inbox</Heading>
        {count ? (
          <>
            <Text>
              {count.added} new{by ? ` (${by})` : ""}, {count.updated} updated, from {count.people}{" "}
              {count.people === 1 ? "person" : "people"} in the Inbox.
            </Text>
            <HStack gap={2}>
              <Button label="Import" variant="primary" size="sm" isDisabled={busy} onClick={() => backfill(false)} />
              <Button label="Cancel" variant="ghost" size="sm" isDisabled={busy} onClick={() => setCount(null)} />
            </HStack>
          </>
        ) : (
          <HStack>
            <Button
              label={busy ? "Counting" : "Count what is new"}
              variant="secondary"
              size="sm"
              isDisabled={busy}
              onClick={() => backfill(true)}
            />
          </HStack>
        )}
        {said ? (
          <Text type="code" size="sm" color="secondary">
            {said}
          </Text>
        ) : null}
      </VStack>
      <Divider />
      <VStack gap={2}>
        <Heading level={2}>Import past Stripe payments</Heading>
        {money ? (
          <>
            <Text>
              {money.payments} payments and {money.refunds} refunds to add, for {money.people} {money.people === 1 ? "person" : "people"}.{" "}
              {money.already} already here{money.noEmail ? `, ${money.noEmail} with no address skipped` : ""}.
            </Text>
            <HStack gap={2}>
              <Button label="Import" variant="primary" size="sm" isDisabled={busy} onClick={() => fromStripe(false)} />
              <Button label="Cancel" variant="ghost" size="sm" isDisabled={busy} onClick={() => setMoney(null)} />
            </HStack>
          </>
        ) : (
          <HStack>
            <Button
              label={busy ? "Counting" : "Count what is new"}
              variant="secondary"
              size="sm"
              isDisabled={busy}
              onClick={() => fromStripe(true)}
            />
          </HStack>
        )}
        {paidSaid ? (
          <Text type="code" size="sm" color="secondary">
            {paidSaid}
          </Text>
        ) : null}
      </VStack>
      <Divider />
      <VStack gap={2}>
        <Heading level={2}>Import Instagram leads</Heading>
        <Text type="supporting">The from-muse-leads-sync file from Dropbox, MUSE folder.</Text>
        <FileInput
          label="Instagram leads file"
          isLabelHidden
          accept=".json,application/json"
          value={dmFile}
          isDisabled={busy}
          onChange={(f) => pickDm(Array.isArray(f) ? (f[0] ?? null) : f)}
        />
        {dm && dmItems ? (
          <>
            <Text>
              {dm.added} new, {dm.updated} updated, {dm.same} already here, {dm.skipped + dm.gone} skipped.
            </Text>
            <HStack gap={2}>
              <Button label="Import" variant="primary" size="sm" isDisabled={busy} onClick={() => fromDm(dmItems, false)} />
              <Button label="Cancel" variant="ghost" size="sm" isDisabled={busy} onClick={() => pickDm(null)} />
            </HStack>
          </>
        ) : null}
        {dmSaid ? (
          <Text type="code" size="sm" color="secondary">
            {dmSaid}
          </Text>
        ) : null}
      </VStack>
      <Divider />
      <HapticTest />
      <Divider />
      <HStack gap={2}>
        <Button label="Clients CSV" variant="secondary" size="sm" onClick={() => exportCsv().catch((e: unknown) => alert(errorText(e)))} />
        <Button
          label="Activity CSV"
          variant="secondary"
          size="sm"
          onClick={() => exportCsv("activity").catch((e: unknown) => alert(errorText(e)))}
        />
        <Button label="Sign out on this device" variant="ghost" size="sm" onClick={signOut} />
      </HStack>
    </Page>
  );
}
