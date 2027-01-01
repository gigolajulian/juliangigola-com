/* The JG Desk connector's host and path (`lib/admin/mcp.ts`). On that host the Worker answers only the connector (plus
   /.well-known/ and /cdn-cgi/, which Access's OAuth may need): the site's pages and /admin are never served there.
   Static files in public/ are served by the assets layer before the Worker runs; they are public anyway, and the whole
   host sits behind its Access app. */

export const MCP_HOST = "mcp.juliangigola.com";
export const MCP_PATH = "/api/admin/mcp";

export function mcpHostOnly(request: Request): Response | null {
  const url = new URL(request.url);
  if (url.hostname !== MCP_HOST || url.pathname === MCP_PATH || /^\/(\.well-known|cdn-cgi)\//.test(url.pathname)) return null;
  return new Response("Not found.", { status: 404, headers: { "content-type": "text/plain" } });
}
