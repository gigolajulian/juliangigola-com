import { beforeEach, vi } from "vitest";
import { net, resetBreakers } from "@/lib/net";

// Outbound retries wait no wall time in tests, and no test inherits another's failing hosts.
net.baseMs = 0;
beforeEach(() => resetBreakers());

// A signed Access JWT needs a key pair and a certs endpoint; route tests stand in for one with
// `cf-access-jwt-assertion` equal to the env's TEST_ACCESS. A real token still goes through `viaAccess` itself.
vi.mock("@/lib/admin/access", async (actual) => {
  const real = await actual<typeof import("@/lib/admin/access")>();
  return {
    ...real,
    viaAccess: async (request: Request, env: import("@/lib/admin/access").AccessEnv & { TEST_ACCESS?: string }) => {
      const given = request.headers.get("cf-access-jwt-assertion");
      if (env?.TEST_ACCESS && given === env.TEST_ACCESS) return true;
      return real.viaAccess(request, env);
    },
  };
});
