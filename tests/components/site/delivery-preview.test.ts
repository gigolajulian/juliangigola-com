import { describe, expect, it, vi } from "vitest";

/* /delivery link previews (Julian, 2026-11-30): the gallery's own cover, only while the gallery opens. */

const g = vi.hoisted(() => ({ value: {} as unknown }));
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: async () => ({ env: {} }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/proofs/delivery-serve", () => ({ deliveryIn: async () => g.value }));

const { generateMetadata } = await import("@/app/delivery/[id]/page");
const p = { token: "t", finals: [{ id: "a", file: "A.jpg", w: 4000, h: 6000, bytes: 1, crc: 1 }, { id: "b", file: "B.jpg", w: 6000, h: 4000, bytes: 1, crc: 1 }], card: { id: "b" } };
const meta = () => generateMetadata({ params: Promise.resolve({ id: "11072026-jcmjd7c7" }) });

describe("a delivery's link preview", () => {
  it("is the cover at 800 wide while the gallery opens", async () => {
    g.value = { p };
    const m = await meta();
    expect(m.openGraph?.images).toEqual([{ url: "/delivery/11072026-jcmjd7c7/f/b?w=800", width: 800, height: 533, alt: "" }]);
    expect(m.robots).toMatchObject({ index: false });
  });
  it.each(["locked", "offline", "closed"])("has no photo when %s", async (shut) => {
    g.value = { shut, p };
    const m = await meta();
    expect(m.openGraph).toBeUndefined();
    expect(m.twitter).toBeUndefined();
  });
});
