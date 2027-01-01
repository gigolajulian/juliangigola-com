import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { FootLast } from "@/components/site/foot-parts";
import { PhotoNotice } from "@/components/site/photo-notice";

/* The copyright year when the page's HTML and the visitor's clock are in different years. */

const page = (
  <>
    <FootLast line="l" time="t">
      Legal
    </FootLast>
    <PhotoNotice />
  </>
);

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("the copyright year", () => {
  it.each([
    ["built last year", "2026-12-15T20:00:00Z", "2027-02-01T20:00:00Z", "2027"],
    ["a server already in next year", "2027-01-15T20:00:00Z", "2026-12-15T20:00:00Z", "2026"],
  ])("%s: no hydration error, and the visitor's year shows", async (_, server, browser, year) => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(server) });
    const box = document.body.appendChild(document.createElement("div"));
    box.innerHTML = renderToString(page);
    vi.setSystemTime(Date.parse(browser));
    const errors: unknown[] = [];
    const root = await act(async () => hydrateRoot(box, page, { onRecoverableError: (e) => errors.push(e) }));
    expect(errors).toEqual([]);
    expect(box.textContent).toContain(`© ${year} Julian Gigola`);
    expect(box.textContent).toContain(`© Copyright ${year}`);
    await act(async () => root.unmount());
  });
});
