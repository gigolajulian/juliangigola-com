/* The JG Desk connector's host and path (`lib/admin/mcp.ts`). On that host only the connector answers: the site and
   /admin are never served there, whatever its Access app lets through. */

export const MCP_HOST = "mcp.juliangigola.com";
export const MCP_PATH = "/api/admin/mcp";

export function mcpHostOnly(request: Request): Response | null {
  const url = new URL(request.url);
  if (url.hostname !== MCP_HOST || url.pathname === MCP_PATH) return null;
  return new Response("Not found.", { status: 404, headers: { "content-type": "text/plain" } });
}
