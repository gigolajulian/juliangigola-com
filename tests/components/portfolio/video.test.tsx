import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { VideoIndex } from "@/components/portfolio/video";
import { CONTENT } from "@/lib/content";
import { CHAPTERS } from "@/lib/work/chapters";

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

describe("the film room (?filmroom=1)", () => {
  const room = () => {
    vi.stubEnv("NEXT_PUBLIC_FILMROOM", "1");
    return render(<VideoIndex videos={videos} onwards={{ href: "/portfolio/editorial", name: "Editorial" }} />);
  };
  beforeEach(() => {
    HTMLImageElement.prototype.decode = () => Promise.resolve();
    vi.stubGlobal("scrollTo", () => {});
    Element.prototype.scrollTo = () => {};
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    history.replaceState(null, "", "/");
  });
  const tell = (m: object) =>
    act(async () => {
      const f = document.querySelector("iframe")!;
      dispatchEvent(new MessageEvent("message", { source: f.contentWindow, data: JSON.stringify(m) }));
    });

  it("loads no player before a press, starts silent, and goes dark only once frames move", async () => {
    room();
    expect(document.querySelector("iframe")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Play Director’s Reel" }));
    expect(document.querySelector("iframe")!.src).toContain("muted=1");
    expect(document.documentElement.hasAttribute("data-lights")).toBe(false);
    await tell({ event: "playProgress", data: { seconds: 8, duration: 64 } });
    expect(document.documentElement.hasAttribute("data-lights")).toBe(true);
    // 8s in is the second chapter
    expect([...document.querySelectorAll(".fr-tr b")].findIndex((b) => b.hasAttribute("data-on"))).toBe(1);
  });

  it("opens on the film its anchor names", async () => {
    history.replaceState(null, "", "/portfolio/video#pear-vc");
    room();
    expect(await screen.findByRole("heading", { level: 2, name: "Pear VC Campaign" })).toBeTruthy();
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("offers the next film when one ends, and never the hour-long one", async () => {
    history.replaceState(null, "", "/portfolio/video#paydar");
    room();
    await screen.findByRole("heading", { level: 2, name: "Dide O Del" });
    fireEvent.click(screen.getByRole("button", { name: "Play Dide O Del" }));
    await tell({ event: "infoDelivery", info: { playerState: 1, currentTime: 60, duration: 61 } });
    await tell({ event: "onStateChange", info: 0 });
    expect(await screen.findByRole("button", { name: "Play Purgation" })).toBeTruthy();
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("shows a film when its title is pointed at, plays it on a press, and leaves a playing film alone", async () => {
    history.replaceState(null, "", "/portfolio/video");
    room();
    const title = (name: string) => screen.getByRole("button", { name: new RegExp(name) });
    fireEvent.pointerMove(title("04 ?The Description"), { pointerType: "mouse" });
    await screen.findByRole("heading", { level: 2, name: "The Description" });
    expect(document.querySelector("iframe")).toBeNull();
    expect(location.hash).toBe(""); // looking is not opening
    fireEvent.click(title("04 ?The Description"));
    expect(document.querySelector("iframe")!.src).toContain("E7N7HDnQjfI");
    fireEvent.pointerMove(title("02 ?Clean"), { pointerType: "mouse" });
    await act(async () => {});
    expect(document.querySelector("iframe")!.src).toContain("E7N7HDnQjfI");
    expect(document.querySelector(".fr-films [aria-current]")!.textContent).toBe("04The Description");
  });

  it("plays the title that was pressed, though the pointer crosses another while its still loads", async () => {
    const go: (() => void)[] = [];
    HTMLImageElement.prototype.decode = () => new Promise<void>((r) => go.push(r));
    room();
    fireEvent.click(screen.getByRole("button", { name: /05 ?Wonderland/ }));
    fireEvent.pointerMove(screen.getByRole("button", { name: /06 ?Pear VC/ }), { pointerType: "mouse" });
    await act(async () => go.forEach((g) => g()));
    expect(document.querySelector("iframe")!.src).toContain("9QGO20Jgz7s");
  });

  it("hands the focus to the film when the control that has it hides", async () => {
    room();
    fireEvent.click(screen.getByRole("button", { name: "Play Director’s Reel" }));
    await tell({ event: "playProgress", data: { seconds: 8, duration: 64 } });
    await tell({ event: "pause" });
    const next = screen.getByRole("button", { name: "Next film" });
    next.focus();
    fireEvent.click(next);
    await screen.findByRole("heading", { level: 2, name: "Clean" });
    expect(document.activeElement!.className).toBe("fr-hit");
  });

  it("gives every start its own frame, so the last player's messages are not taken for the new one's", async () => {
    room();
    fireEvent.click(screen.getByRole("button", { name: "Play Director’s Reel" }));
    const first = document.querySelector("iframe");
    fireEvent.click(screen.getByRole("button", { name: "Next film" }));
    await screen.findByRole("heading", { level: 2, name: "Clean" });
    fireEvent.click(screen.getByRole("button", { name: "Play Clean" }));
    expect(document.querySelector("iframe")).not.toBe(first);
  });

  it("tells a player that was not up yet about a press on Sound", async () => {
    room();
    fireEvent.click(screen.getByRole("button", { name: "Play Director’s Reel" }));
    fireEvent.click(screen.getByRole("button", { name: "Sound off" }));
    const said = vi.spyOn(document.querySelector("iframe")!.contentWindow!, "postMessage");
    await tell({ event: "ready" });
    expect(said.mock.calls.some(([m]) => m === JSON.stringify({ method: "setMuted", value: false }))).toBe(true);
  });

  it("starts silent on a phone when sound was asked for, and offers Unmute when the browser will not allow it", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === "(hover:none)", addEventListener() {}, removeEventListener() {} }));
    room();
    fireEvent.click(screen.getByRole("button", { name: "Play with sound" }));
    expect(document.querySelector("iframe")!.src).toContain("muted=1");
    await tell({ event: "playProgress", data: { seconds: 1, duration: 64 } });
    expect(screen.getByRole("button", { name: "Sound on" })).toBeTruthy();
    await tell({ event: "pause" }); // an iPhone stops the film the moment the page turns the sound on
    fireEvent.click(screen.getByRole("button", { name: "Unmute" }));
    expect(screen.getByRole("button", { name: "Sound on" })).toBeTruthy();
  });

  it("keeps a chapter pressed while an ended film waits for the next still", async () => {
    let go = () => {};
    room();
    fireEvent.click(screen.getByRole("button", { name: "Play Director’s Reel" }));
    await tell({ event: "playProgress", data: { seconds: 63, duration: 64 } });
    HTMLImageElement.prototype.decode = () => new Promise<void>((r) => (go = r));
    await tell({ event: "finish" });
    fireEvent.keyDown(document.body, { key: "2" });
    await act(async () => go());
    expect(document.querySelector("iframe")).toBeTruthy();
    expect(screen.queryByText("Next film", { selector: "p" })).toBeNull();
  });

  it("leaves the next page's address alone when they go before a film has opened", async () => {
    let go = () => {};
    HTMLImageElement.prototype.decode = () => new Promise<void>((r) => (go = r));
    const { unmount } = room();
    fireEvent.click(screen.getByRole("button", { name: "Next film" }));
    unmount();
    history.replaceState(null, "", "/about");
    await act(async () => go());
    expect(location.hash).toBe("");
  });

  it("has chapters for every film, in order, starting at 0", () => {
    for (const id of ["reel", ...videos.map((v) => v.id)]) {
      const { marks, dur } = CHAPTERS[id];
      expect(marks[0]).toBe(0);
      marks.forEach((m, i) => i && expect(m).toBeGreaterThan(marks[i - 1]));
      expect(marks.at(-1)!).toBeLessThan(dur);
    }
  });
});
