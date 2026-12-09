import { describe, expect, it } from "vitest";
import { scannerMiss } from "@/lib/edge/scanner-miss";

const at = (path: string) => scannerMiss(new Request(`https://juliangigola.com${path}`));

describe("scannerMiss", () => {
  it("answers a scanner's probe with a tiny 404", async () => {
    for (const p of ["/.env", "/.git/config", "/.dev.vars", "/wp-login.php", "/admin/config.php", "/backup.sql", "/wordpress/", "/cgi-bin/x", "/x/.aws/credentials"]) {
      const r = at(p);
      expect(r?.status, p).toBe(404);
      expect((await r!.text()).length).toBeLessThan(20);
    }
  });

  it("leaves every real path to the site", () => {
    for (const p of ["/", "/headshots", "/.well-known/security.txt", "/admin/leads", "/api/leads", "/work/nova/01.jpg", "/portfolio/nova", "/delivery/x/zip", "/sitemap.xml"]) {
      expect(at(p), p).toBeNull();
    }
  });
});
