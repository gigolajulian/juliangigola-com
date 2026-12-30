import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { DeliveryGallery } from "@/components/proofs/delivery";
import type { PublicDelivery } from "@/lib/proofs/proof-model";
import { GOOGLE_REVIEW } from "@/lib/reviews";

/* `components/proofs/delivery.tsx`: the client's finished photos. These
   cover the split gate (`?proofwall=0`): any email opens it, each download
   is logged under it, and models get their own view and zip. */

const final = (id: string, over: Partial<PublicDelivery["finals"][number]> = {}) => ({
  id,
  file: `${id}.jpg`,
  w: 1200,
  h: 1800,
  bytes: 4e6,
  v: 7,
  model: null,
  top: false,
  ...over,
});
const delivery = (over: Partial<PublicDelivery> = {}): PublicDelivery => ({
  finals: [final("a"), final("b"), final("c")],
  cover: "b",
  closesAt: null,
  subhead: null,
  labels: false,
  ...over,
});

const fetchMock = vi.fn(async () => new Response("{}"));
const bodies = () =>
  (fetchMock.mock.calls as unknown as [string, RequestInit][]).map(([url, init]) => [url, JSON.parse(init.body as string)]);

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, "", "/?proofwall=0");
  vi.stubGlobal("fetch", fetchMock);
  // jsdom does not navigate; the click still logs and marks the download.
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  sessionStorage.clear(); // the gallerynine choice lasts the tab
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockClear();
  history.replaceState(null, "", "/");
});

const enter = (email = "a@b.co") => {
  fireEvent.change(screen.getByLabelText("Your email"), { target: { value: email } });
  fireEvent.submit(screen.getByRole("button", { name: "Open photos" }).closest("form")!);
};

describe("DeliveryGallery", () => {
  it("the gate shows the cover final and refuses an address that is not an email", () => {
    const { container } = render(<DeliveryGallery id="d1" initial={delivery()} />);
    expect(container.querySelector(".dlv-photo img")?.getAttribute("src")).toBe("/delivery/d1/f/b?v=7");
    enter("nope");
    expect(screen.getByRole("alert").textContent).toBe("That email does not look right.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("an email opens the finals and logs the open under it", async () => {
    render(<DeliveryGallery id="d1" initial={delivery()} />);
    enter(" a@b.co ");
    expect(await screen.findByRole("button", { name: "Download all · 12 MB" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Open photo/ })).toHaveLength(3);
    expect(bodies()).toEqual([["/api/proof/d1/track", { email: "a@b.co", kind: "open" }]]);
  });

  it("Download all is logged, then reads Downloaded and stays so in this browser", async () => {
    render(<DeliveryGallery id="d1" initial={delivery()} />);
    enter();
    const all = await screen.findByRole("button", { name: "Download all · 12 MB" });
    expect(screen.queryByRole("link", { name: "Leave a review" })).toBeNull();
    fireEvent.click(all);
    expect(screen.getByRole("link", { name: "Leave a review" }).getAttribute("href")).toBe(GOOGLE_REVIEW);
    expect(bodies()[1]).toEqual(["/api/proof/d1/track", { email: "a@b.co", kind: "download", id: "all" }]);
    expect(screen.getByRole("button", { name: /^Downloaded · / })).toBeTruthy();
    expect(Object.keys(JSON.parse(localStorage.getItem("dlv-done:d1:a@b.co")!))).toEqual(["all"]);
  });

  // Both looks: the nine changes, and the gallery from before behind ?gallerynine=0.
  it.each([
    ["1", "Save full size"],
    ["0", "Save"],
  ])("the lightbox steps with the arrows, saves one photo, and closes on Escape (gallerynine=%s)", async (nine, save) => {
    history.replaceState(null, "", `/?proofwall=0&gallerynine=${nine}`);
    render(<DeliveryGallery id="d1" initial={delivery()} />);
    enter();
    fireEvent.click(await screen.findByRole("button", { name: "Open photo 1" }));
    expect(screen.getByRole("dialog", { name: "Photo 1" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(screen.getByRole("dialog", { name: "Photo 3" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: save }));
    expect(bodies().at(-1)).toEqual(["/api/proof/d1/track", { email: "a@b.co", kind: "download", id: "c" }]);
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("the lightbox shows the 800px copy under the photo and loads the photos either side", async () => {
    const loaded: string[] = [];
    vi.stubGlobal(
      "Image",
      class {
        set src(s: string) {
          loaded.push(s);
        }
      },
    );
    render(<DeliveryGallery id="d1" initial={delivery()} />);
    enter();
    fireEvent.click(await screen.findByRole("button", { name: "Open photo 1" }));
    const img = screen.getByRole("img", { name: "Photo 1" });
    expect(img.getAttribute("style")).toContain("/delivery/d1/f/a?v=7&w=800");
    expect(loaded).toEqual(["/delivery/d1/f/b?v=7", "/delivery/d1/f/c?v=7"]);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(loaded.slice(2)).toEqual(["/delivery/d1/f/c?v=7", "/delivery/d1/f/a?v=7"]);
  });

  it("finals with models open on By model, and a model has its own photos and zip", async () => {
    const finals = [final("a", { model: "M10" }), final("b", { model: "M2" }), final("c", { model: "M2", top: true })];
    render(<DeliveryGallery id="d1" initial={delivery({ finals })} />);
    enter();
    const models = await screen.findAllByRole("button", { name: /^Open model/ });
    // Lightroom's order: 2 before 10.
    expect(models.map((b) => b.getAttribute("aria-label"))).toEqual(["Open model 2", "Open model 10"]);
    fireEvent.click(models[0]);
    expect(screen.getByRole("heading", { name: "SUBJECT2" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Open photo/ })).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Download zip · 8 MB" }));
    expect(bodies().at(-1)).toEqual(["/api/proof/d1/track", { email: "a@b.co", kind: "download", id: "M2" }]);
    fireEvent.click(screen.getByRole("button", { name: "ALL PHOTOS" }));
    expect(screen.getAllByRole("button", { name: /^Open photo/ })).toHaveLength(3);
  });

  it("a save from a model card asks for a review on the next view, not under the finger", async () => {
    const finals = [final("a", { model: "M1" }), final("b", { model: "M2" })];
    render(<DeliveryGallery id="d1" initial={delivery({ finals })} />);
    enter();
    fireEvent.click((await screen.findAllByRole("button", { name: /^Download zip/ }))[0]);
    expect(screen.queryByRole("link", { name: "Leave a review" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ALL PHOTOS" }));
    expect(screen.getByRole("link", { name: "Leave a review" })).toBeTruthy();
  });

  it("on a phone a model's photos go to the share sheet, and a refused share waits for a second tap", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)");
    const share = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("late"), { name: "NotAllowedError" }))
      .mockResolvedValue(undefined);
    Object.assign(navigator, { canShare: () => true, share });
    const finals = [final("a", { model: "M2" }), final("b", { model: "M2" })];
    render(<DeliveryGallery id="d1" initial={delivery({ finals })} />);
    enter();
    fireEvent.click(await screen.findByRole("button", { name: "Save to Photos" }));
    // a second tap while the photos load starts nothing
    fireEvent.click(screen.getByRole("button", { name: "Photos downloading…" }));
    // Safari refused the share after the wait: the photos stay ready for a fresh tap.
    fireEvent.click(await screen.findByRole("button", { name: "Tap to save" }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(2));
    expect(share.mock.calls[1][0].files.map((f: File) => f.name)).toEqual(["a.jpg", "b.jpg"]);
    expect(fetchMock.mock.calls.map((c) => (c as unknown[])[0])).toContain("/delivery/d1/f/a?v=7");
    await waitFor(() => expect(fetchMock.mock.calls.at(-1)?.[0 as never]).toBe("/api/proof/d1/track"));
    expect(fetchMock.mock.calls.filter((c) => (c as unknown[])[0] === "/delivery/d1/f/a?v=7")).toHaveLength(1);
    expect(screen.queryByText(/The zip is in Files/)).toBeNull();
    delete (navigator as { share?: unknown }).share;
    delete (navigator as { canShare?: unknown }).canShare;
  });

  it.each([
    ["1", "Save full size to Photos"],
    ["0", "Save to Photos"],
  ])(
    "on a phone the lightbox shares that one photo's original into Photos, and falls back to its download (gallerynine=%s)",
    async (nine, save) => {
      history.replaceState(null, "", `/?proofwall=0&gallerynine=${nine}`);
      vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)");
      const share = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("no share"));
      Object.assign(navigator, { canShare: () => true, share });
      render(<DeliveryGallery id="d1" initial={delivery()} />);
      enter();
      fireEvent.click(await screen.findByRole("button", { name: "Open photo 2" }));
      const box = within(screen.getByRole("dialog"));
      expect(box.queryByRole("button", { name: "Save" })).toBeNull();
      fireEvent.click(box.getByRole("button", { name: save }));
      await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
      expect(share.mock.calls[0][0].files.map((f: File) => f.name)).toEqual(["b.jpg"]);
      expect(fetchMock.mock.calls.map((c) => (c as unknown[])[0])).toContain("/delivery/d1/dl/b");
      const tracks = () => fetchMock.mock.calls.filter((c) => (c as unknown[])[0] === "/api/proof/d1/track");
      await waitFor(() => expect(tracks()).toHaveLength(2));
      expect(JSON.parse((tracks()[1] as unknown as [string, RequestInit])[1].body as string)).toEqual({
        email: "a@b.co",
        kind: "download",
        id: "b",
      });
      // a share that fails for another reason hands over the original as a download, logged the same way
      fireEvent.click(box.getByRole("button", { name: save }));
      await waitFor(() => expect(tracks()).toHaveLength(3));
      delete (navigator as { share?: unknown }).share;
      delete (navigator as { canShare?: unknown }).canShare;
    },
  );

  it("on a phone a delivery with no models saves every photo to Photos, 30 to a sheet, logged once as all", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)");
    const share = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { canShare: () => true, share });
    const finals = Array.from({ length: 32 }, (_, i) => final(`p${i}`));
    render(<DeliveryGallery id="d1" initial={delivery({ finals, cover: "p0" })} />);
    enter();
    fireEvent.click(await screen.findByRole("button", { name: "Save 1–30 of 32" }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share.mock.calls[0][0].files).toHaveLength(30);
    expect(fetchMock.mock.calls.map((c) => (c as unknown[])[0])).toContain("/delivery/d1/f/p0?v=7");
    // the next tap takes the rest
    fireEvent.click(await screen.findByRole("button", { name: "Save 31–32 of 32" }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(2));
    expect(share.mock.calls[1][0].files.map((f: File) => f.name)).toEqual(["p30.jpg", "p31.jpg"]);
    expect(await screen.findByRole("button", { name: /^Saved · / })).toBeTruthy();
    const downloads = (fetchMock.mock.calls as unknown as [string, RequestInit?][])
      .filter(([u]) => u === "/api/proof/d1/track")
      .map(([u, init]) => [u, JSON.parse(init!.body as string)])
      .filter(([, b]) => b.kind === "download");
    expect(downloads).toEqual([["/api/proof/d1/track", { email: "a@b.co", kind: "download", id: "all" }]]);
    delete (navigator as { share?: unknown }).share;
    delete (navigator as { canShare?: unknown }).canShare;
  });

  it("on a phone Select picks photos by tap and saves only those, logged under the first one picked", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)");
    const share = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { canShare: () => true, share });
    render(<DeliveryGallery id="d1" initial={delivery()} />);
    enter();
    fireEvent.click(await screen.findByRole("button", { name: "Select" }));
    expect((screen.getAllByRole("button", { name: "Save to Photos" }).at(-1) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Pick photo 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Pick photo 1" }));
    expect(screen.getByText("of 3 picked")).toBeTruthy();
    // a tap while picking never opens the photo
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save 2 to Photos" }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share.mock.calls[0][0].files.map((f: File) => f.name)).toEqual(["a.jpg", "c.jpg"]);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull());
    const downloads = (fetchMock.mock.calls as unknown as [string, RequestInit?][])
      .filter(([u]) => u === "/api/proof/d1/track")
      .map(([u, init]) => [u, JSON.parse(init!.body as string)])
      .filter(([, b]) => b.kind === "download");
    expect(downloads).toEqual([["/api/proof/d1/track", { email: "a@b.co", kind: "download", id: "c" }]]);
    delete (navigator as { share?: unknown }).share;
    delete (navigator as { canShare?: unknown }).canShare;
  });

  it("a kept address skips the gate and logs no second open", async () => {
    render(<DeliveryGallery id="d1" initial={delivery()} />).unmount();
    localStorage.setItem("dlv-email:d1", "a@b.co");
    localStorage.setItem("dlv-done:d1:a@b.co", JSON.stringify({ all: "2026-11-19T12:00:00Z" }));
    render(<DeliveryGallery id="d1" initial={delivery()} />);
    expect(await screen.findByRole("button", { name: /^Downloaded · / })).toBeTruthy();
    expect(screen.queryByLabelText("Your email")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a gate submit keeps the address for this gallery", () => {
    render(<DeliveryGallery id="d1" initial={delivery()} />);
    enter(" a@b.co ");
    expect(localStorage.getItem("dlv-email:d1")).toBe("a@b.co");
  });

  it("Back closes the photo, then returns to the models, and arrows add no entries", async () => {
    const finals = [final("a", { model: "M2" }), final("b", { model: "M2" }), final("c", { model: "M10" })];
    render(<DeliveryGallery id="d1" initial={delivery({ finals })} />);
    enter();
    const start = history.length;
    fireEvent.click((await screen.findAllByRole("button", { name: /^Open model/ }))[0]);
    expect(location.search).toContain("m=M2");
    fireEvent.click(screen.getByRole("button", { name: "Open photo 1" }));
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByRole("dialog", { name: "Photo 2" })).toBeTruthy();
    expect(location.search).toContain("p=b");
    expect(history.length).toBe(start + 2);
    history.back();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("heading", { name: "SUBJECT2" })).toBeTruthy();
    history.back();
    await waitFor(() => expect(screen.getAllByRole("button", { name: /^Open model/ })).toHaveLength(2));
  });

  it("a reload on a photo URL lands on that photo", async () => {
    const finals = [final("a", { model: "M2" }), final("b", { model: "M2" })];
    localStorage.setItem("dlv-email:d1", "a@b.co");
    history.replaceState(null, "", "/?proofwall=0&m=M2&p=b");
    render(<DeliveryGallery id="d1" initial={delivery({ finals })} />);
    expect(await screen.findByRole("dialog", { name: "Photo 2" })).toBeTruthy();
  });
  it("on the default wall gate, a kept address opens the photos with no wall and no fetch", async () => {
    history.replaceState(null, "", "/");
    localStorage.setItem("dlv-email:d1", "a@b.co");
    const { container } = render(<DeliveryGallery id="d1" initial={delivery()} />);
    await waitFor(() => expect(container.querySelector(".proof")?.getAttribute("data-wall")).toBe("on"));
    expect(screen.getAllByRole("button", { name: /^Open photo/ })).toHaveLength(3);
    expect(container.querySelector("[inert]")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("a kept address marks the gallery in, so the pre-paint hide lifts; a broken one clears the hide", async () => {
    localStorage.setItem("dlv-email:d1", "a@b.co");
    document.documentElement.dataset.dlvKept = "";
    const { container, unmount } = render(<DeliveryGallery id="d1" initial={delivery()} />);
    await waitFor(() => expect(container.querySelector(".proof[data-dlv]")?.hasAttribute("data-in")).toBe(true));
    unmount();
    localStorage.setItem("dlv-email:d1", "not an address");
    render(<DeliveryGallery id="d1" initial={delivery()} />);
    await waitFor(() => expect(document.documentElement.dataset.dlvKept).toBeUndefined());
    expect(screen.getByLabelText("Your email")).toBeTruthy();
  });
});
