import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { VideoIndex } from "@/components/portfolio/video";
import { CONTENT } from "@/lib/content";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLMediaElement.prototype.play = () => Promise.resolve();
HTMLMediaElement.prototype.pause = () => {};

const videos = CONTENT.videos;

describe("VideoIndex", () => {
  it("renders the film count heading and a play button per film", () => {
    render(<VideoIndex videos={videos} />);
    expect(screen.getAllByRole("heading", { level: 1 })[0].textContent).toMatch(/^Motion · \d+ films$/);
    expect(screen.getAllByRole("button", { name: /^Play / }).length).toBeGreaterThan(0);
  });

  it("tags each film by kind and credit, and ends on an ask with the next discipline", () => {
    const { container } = render(<VideoIndex videos={videos} onwards={{ href: "/portfolio/editorial", name: "Editorial" }} />);
    const tags = [...container.querySelectorAll(".mo-row .ds-ir .r")].map((e) => e.textContent);
    expect(tags.some((t) => t?.startsWith("Music video · "))).toBe(true);
    expect(tags.some((t) => t?.startsWith("Brand film · "))).toBe(true);
    expect(container.querySelector('.mo-end a[href="/contact/form?type=video&ref=Motion"]')).toBeTruthy();
    expect(container.querySelector('.mo-end a[href="/portfolio/editorial"]')?.textContent).toBe("Next · Editorial");
  });
});
