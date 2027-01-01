/* eslint-disable @next/next/no-img-element -- a plain img is the fixture */
import { beforeAll, describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PhotoNotice } from "@/components/site/photo-notice";

beforeAll(() => {
  // jsdom has no Web Animations.
  Element.prototype.animate = (() => ({ cancel() {}, onfinish: null })) as never;
});

describe("PhotoNotice", () => {
  it("starts hidden", () => {
    render(<PhotoNotice />);
    expect(document.querySelector<HTMLElement>("[role=status]")!.style.visibility).toBe("hidden");
  });

  it("a double right click on a photo says who owns it", () => {
    render(
      <>
        <PhotoNotice />
        <img alt="frame" />
      </>,
    );
    const img = screen.getByAltText("frame");
    // The first click only keeps the menu shut.
    expect(fireEvent.contextMenu(img)).toBe(false);
    expect(document.querySelector<HTMLElement>("[role=status]")!.textContent).not.toMatch(/This photo/);
    fireEvent.contextMenu(img);
    expect(document.querySelector<HTMLElement>("[role=status]")!.textContent).toMatch(/This photo/);
  });

  it("without WebGL it still shows, on a plain plate", async () => {
    render(
      <>
        <PhotoNotice />
        <img alt="frame" />
      </>,
    );
    fireEvent.contextMenu(screen.getByAltText("frame"));
    fireEvent.contextMenu(screen.getByAltText("frame"));
    const box = document.querySelector<HTMLElement>("[role=status]")!;
    await waitFor(() => expect(box.style.visibility).toBe("visible"));
    await waitFor(() => expect(box.hasAttribute("data-plain")).toBe(true));
    await waitFor(() => expect(box.style.opacity).toBe("1"));
  });
});
