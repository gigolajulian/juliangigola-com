/* A paper's photo, sealed like the lead it belongs to and kept under its own hash, so the same photo is kept once.
   The desk's upload (`app/api/leads/invoice-photo`) and the connector's quotes both put it here. */
import { sha256Hex } from "@/lib/token";
import type { InboxKV as KV } from "@/lib/kv";
import type { Sealer } from "@/lib/seal";

/** A JPEG data URL under 3 MB, as the desk frames it down. */
export const okPhoto = (photo: unknown): photo is string => typeof photo === "string" && photo.startsWith("data:image/jpeg;base64,") && photo.length <= 4_000_000;

/** Its KV key, `invoice-photo:` and 32 hex of its hash; written only when it is not there yet. */
export async function keepPhoto(kv: Pick<KV, "get" | "put">, seal: Sealer, photo: string): Promise<string> {
  const key = `invoice-photo:${(await sha256Hex(photo)).slice(0, 32)}`;
  if (!(await kv.get(key))) await kv.put(key, await seal.seal(photo));
  return key;
}
