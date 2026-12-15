import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { endView, takeEvents } from "@/lib/analytics/track";

/* A note the server accepted is the "sent" step, once, however often the form redraws. */

vi.mock("@/components/enquiry/submit", () => ({ INITIAL: { status: "sent" }, submitOrKeep: async (s: unknown) => s }));

import { useEnquiry } from "@/components/enquiry/flow";

const Probe = () => (useEnquiry(), null);

beforeEach(() => (endView(), takeEvents()));

describe("enquiry sent event", () => {
  it("fires sent once", () => {
    const { rerender } = render(<Probe />);
    rerender(<Probe />);
    expect(takeEvents()).toEqual([["sent", ""]]);
  });
});
