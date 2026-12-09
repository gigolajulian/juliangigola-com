/* Path scanners (/.env, /.git/config, /wp-login.php) get a few bytes instead of the site's full 404 page,
   which renders through OpenNext at 86 to 397 KB a try. Only paths the site can never serve match:
   a dot-folder other than /.well-known, a server-script or config extension, or a known CMS prefix. */

const DOT = /\/\.(?!well-known\/)/;
const EXT = /\.(php\d?|aspx?|jsp|cgi|env|sql|bak|old|ini|ya?ml|config|conf|log|sh)$/i;
const CMS = /^\/(wp-|wordpress|phpmyadmin|cgi-bin|vendor\/|xmlrpc)/i;

export function scannerMiss(request: Request): Response | null {
  const path = new URL(request.url).pathname;
  if (!DOT.test(path) && !EXT.test(path) && !CMS.test(path)) return null;
  return new Response("Not found.", { status: 404, headers: { "content-type": "text/plain", "cache-control": "public, max-age=86400" } });
}
