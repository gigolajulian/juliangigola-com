import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const prefetch = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch }) }));

import Link from "@/components/site/intent-link";

describe("IntentLink", () => {
  it("prefetches on pointer, touch and focus, and keeps the caller's handlers", () => {
    const own = vi.fn();
    render(<Link href="/portfolio" onPointerEnter={own}>Portfolio</Link>);
    const a = screen.getByRole("link", { name: "Portfolio" });
    expect(prefetch).not.toHaveBeenCalled();
    fireEvent.pointerEnter(a);
    fireEvent.touchStart(a);
    fireEvent.focus(a);
    expect(prefetch).toHaveBeenCalledTimes(3);
    expect(prefetch).toHaveBeenCalledWith("/portfolio");
    expect(own).toHaveBeenCalledOnce();
  });
});
