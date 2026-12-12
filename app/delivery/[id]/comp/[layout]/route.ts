import { openDelivery } from "@/lib/proofs/delivery";
import { customComp, readyComp } from "@/lib/proofs/comp-card-serve";
import { logged } from "@/lib/utils";

/* A comp card PDF (`comp-card-serve.ts`). Only while the delivery opens: never locked, offline or closed. */
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; layout: string }> };

async function answer(request: Request, { params }: Ctx, make: typeof readyComp) {
  const { id, layout } = await params;
  const g = await openDelivery(id, request.headers.get("cookie"));
  if (!g) return new Response("Not found", { status: 404 });
  const r = await make(request, g.env, g.p, id, layout).catch(logged("comp card"));
  return r ?? new Response("Try again shortly", { status: 503, headers: { "retry-after": "5" } });
}

export const GET = (request: Request, ctx: Ctx) => answer(request, ctx, readyComp);
export const POST = (request: Request, ctx: Ctx) => answer(request, ctx, customComp);
