/* The leads, read only, for Claude's drafts token: /api/leads's GET (list, or `?id=` one lead) at a path inside the
   /admin Access app. No PATCH, POST or DELETE here. The gate is the same (`lib/admin/gate.ts`); which callers it lets
   in on this path is `LEADS_READ` in `lib/admin/access.ts`. Julian's sign-in reads here too. */
export { GET } from "@/app/api/leads/route";

export const dynamic = "force-dynamic";
