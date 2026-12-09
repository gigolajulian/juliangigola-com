import { describe, expect, it } from "vitest";
import { canonicalEmail } from "@/lib/seal";

describe("canonicalEmail", () => {
  it("drops Gmail dots and +tags, leaves other domains as typed", () => {
    expect(canonicalEmail(" Gigola.Julian+site@GoogleMail.com ")).toBe("gigolajulian@gmail.com");
    expect(canonicalEmail("a.b+c@example.com")).toBe("a.b+c@example.com");
  });
});
