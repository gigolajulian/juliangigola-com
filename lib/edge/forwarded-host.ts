/* A visitor's own X-Forwarded-Host never reaches the app. OpenNext copies that header over Host, and Next builds
   request.url from Host, so without this a client picks the hostname every route sees: the Turnstile secret
   (lib/turnstile.ts secretFor), the previews-only rule for QA's token (lib/admin/access.ts) and the connector's host.
   Cloudflare's edge sets the real Host; nothing in front of this Worker needs the header. */

export function dropForwardedHost(request: Request): Request {
  if (!request.headers.has("x-forwarded-host")) return request;
  const headers = new Headers(request.headers);
  headers.delete("x-forwarded-host");
  return new Request(request, { headers });
}
