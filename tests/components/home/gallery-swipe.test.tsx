import { describe, expect, it } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { HomeGallery } from "@/components/home/gallery";
import type { HomeGalFrame } from "@/lib/home/data";

/* The home gallery on touch: a swipe left steps on, a swipe right goes back as far as this visit went, never past the
   first frame, and a mostly vertical drag is left to the page. */
const frames = ["a", "b", "c"].map((s) => ({ src: `/work/${s}/01.jpg`, slug: s, name: s, title: s.toUpperCase(), x: 50 })) as unknown as HomeGalFrame[];
const swipe = (el: Element, dx: number, dy = 0) => {
  fireEvent.touchStart(el, { touches: [{ clientX: 200, clientY: 300 }] });
  fireEvent.touchEnd(el, { changedTouches: [{ clientX: 200 + dx, clientY: 300 + dy }] });
};

describe("home gallery swipe", () => {
  it("steps on, back to the frames seen, and no further", () => {
    const { container } = render(<HomeGallery frames={frames} />);
    const gal = container.querySelector(".ds-gal")!;
    const at = () => container.querySelector(".ds-gal-cap span")!.textContent!.slice(0, 2);
    swipe(gal, 120);
    expect(at()).toBe("01"); // nothing before the first frame
    swipe(gal, -120);
    swipe(gal, -120);
    expect(at()).toBe("03");
    swipe(gal, 120);
    expect(at()).toBe("02");
    swipe(gal, 30, -200); // mostly vertical: the page scrolls, the frame stays
    expect(at()).toBe("02");
    swipe(gal, 120);
    swipe(gal, 120);
    expect(at()).toBe("01");
    const btn = container.querySelector(".ds-gal-step")!;
    fireEvent.touchStart(btn, { touches: [{ clientX: 200, clientY: 300 }] }); // a tap: down, up, click
    fireEvent.touchEnd(btn, { changedTouches: [{ clientX: 200, clientY: 300 }] });
    fireEvent.click(btn);
    expect(at()).toBe("02"); // the tap still steps on
  });
});
