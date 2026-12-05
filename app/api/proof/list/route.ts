import { gated, listGalleries, param } from "@/lib/proofs/desk-api";

/* GET /api/proof/list: every gallery for the desk, opened, with its client link. */

export const dynamic = "force-dynamic";

export const GET = gated(async (g, request) => listGalleries(g, param(request, "all") === "1"));
