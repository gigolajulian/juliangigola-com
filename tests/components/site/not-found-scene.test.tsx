import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NotFoundScene } from "@/components/site/not-found-scene";

describe("NotFoundScene", () => {
  it("fills in the path without a fine pointer", () => {
    render(
      <NotFoundScene>
        <h1 data-numerals>404</h1>
        <p data-requested-path>...</p>
      </NotFoundScene>,
    );
    expect(screen.getByRole("heading", { name: "404" })).toBeTruthy();
    expect(document.querySelector("[data-requested-path]")?.textContent).toBe("/");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("sets every head flag in the error shell, where the layout's head scripts never ran", () => {
    const html = document.documentElement;
    for (const k of ["ds", "homefix", "sky", "v4pages"]) delete html.dataset[k];
    sessionStorage.clear();
    // jsdom runs no injected script: take its text and run it as the browser would
    const append = vi.spyOn(document.head, "append").mockImplementation((s) => new Function((s as HTMLScriptElement).text)());
    render(<NotFoundScene>{null}</NotFoundScene>);
    append.mockRestore();
    expect(["ds", "homefix", "sky", "v4pages"].filter((k) => k in html.dataset)).toEqual(["ds", "homefix", "sky", "v4pages"]);
  });
});
