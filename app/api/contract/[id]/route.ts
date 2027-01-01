import { sealedStore } from "@/lib/kv";
import {
  copyName,
  isComplete,
  openSigning,
  publicContract,
  readContract,
  sign,
  signedCopy,
  claimFinal,
  signersOf,
  writeContract,
  writeSigner,
  type Contract,
  type Slot,
} from "@/lib/contracts/contract";
import { contractStep } from "@/lib/contracts/contract-lead";
import { sendClient, signedMail } from "@/lib/proofs/proof-mail";
import { alertHello } from "@/lib/email/hello-mail";
import { bodyOf, json, limited } from "@/lib/http";
import { logged } from "@/lib/utils";

/* ── contracts, the client's side ─────────────────────────────────
 * POST {name, email, agree, hash, mark | typed}: the signature. The id in the path is the
 * only key: the client's contract id, or a second signer's own token. Stored first, then the lead,
 * then the mails, so a lead or a mail that fails never loses a signature. The lead moves to Signed
 * and everyone gets the final copy only once every signer has signed.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

/** Same words to the client either way; the status says it is broken, not missing. */
const UNAVAILABLE = "This contract is not available.";

/** A sealed read: its value (null when missing), or the 500 when it is there but will not open, logged under `label`. */
async function openOr<T>(label: string, read: Promise<T>): Promise<T | Response> {
  const v = await read.catch(logged(label));
  return v === undefined ? json({ error: UNAVAILABLE }, 500) : v;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { env, seal: s, kv } = await sealedStore();
  if (!kv || !s) return json({ error: UNAVAILABLE }, 404);
  const open = await openOr("contract sign open", openSigning(kv, s, (await params).id));
  if (open instanceof Response) return open;
  if (!open || !open.c.sentAt) return json({ error: UNAVAILABLE }, 404);
  const { c: draft, as } = open;
  const slow = await limited(env.PUBLIC_WRITE_LIMIT, "sign", request, (await params).id);
  if (slow) return slow;
  const b = (await bodyOf(request, 1_000_000)) ?? {};
  const at = new Date().toISOString();
  const contract = await sign(
    draft,
    {
      name: b.name,
      email: b.email,
      agree: b.agree,
      seen: b.hash,
      mark: b.mark,
      typed: b.typed,
      ip: request.headers.get("cf-connecting-ip") ?? "",
      ua: request.headers.get("user-agent") ?? "",
    },
    at,
    as,
  );
  if ("error" in contract) return json({ error: contract.error }, contract.status);
  if (as === "client") await writeContract(kv, s, contract);
  else await writeSigner(kv, s, contract);
  // The other one's signature as it stands now, not as it stood when this page opened.
  const reread = contract.second ? await readContract(kv, s, contract.id).catch(logged("contract sign reread")) : null;
  // Voided while their page was open: the signature stays on record, the contract stays cancelled.
  if (reread?.voidedAt) return json({ error: "This contract was cancelled. I'll send you a new one." }, 409);
  // A stale reread never drops the signature just stored.
  const now: Contract = !reread?.second
    ? contract
    : as === "client"
      ? { ...reread, signed: contract.signed }
      : { ...reread, second: { ...reread.second, signed: contract.second!.signed } };
  const sig = (as === "client" ? contract.signed : contract.second?.signed)!;
  const role = as === "second" ? ` as ${contract.second!.role}` : "";
  const done = isComplete(now);
  await contractStep(
    kv,
    s,
    contract.lead,
    done ? "Signed" : "Sent",
    done
      ? { at, kind: "contract", ref: `signed:${contract.id}`, note: sig.name }
      : { at, kind: "contract", ref: `signed:${contract.id}:${as}`, note: `${sig.name}${role}, 1 of 2` },
  );
  const copyFor = (slot: Slot) => ({ html: signedCopy(now, slot), filename: copyName(now) });
  // Done: every signer gets the final copy. Not yet: only the one who just signed, with who it waits on.
  // The final copies go once: a catch-up on the desk may have sent them already.
  const final = done && (await claimFinal(kv, contract.id, at));
  const to = final ? signersOf(now).filter((x) => x.signed?.email) : [{ slot: as, signed: sig }];
  const [mailed] = await Promise.all([
    done && !final ? Promise.resolve(true) : sendClient(env.CLIENT_EMAIL, sig.email, signedMail(now, copyFor(as), as)),
    ...to.filter((x) => x.slot !== as).map((x) => sendClient(env.CLIENT_EMAIL, x.signed!.email, signedMail(now, copyFor(x.slot), x.slot))),
    alertHello(
      env.EMAIL,
      `${done ? "Signed" : "Signed 1 of 2"}: ${contract.to.name}`,
      [
        `${sig.name} (${sig.email}) signed${role} the contract for ${contract.to.name}.`,
        ...(done ? [] : ["Waiting on the other signature."]),
        `SHA-256 ${sig.hash}`,
        "",
        "Leads: https://juliangigola.com/admin/leads",
      ],
      { who: { name: sig.name, email: sig.email }, re: "Your contract" },
    ),
  ]);
  const page = await publicContract(now, as);
  return json({ signed: page.signed, signers: page.signers, mailed });
}
