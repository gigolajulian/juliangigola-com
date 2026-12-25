import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { WholeStyles } from "@/components/admin/whole-styles";

/* A desk that opened without one of its stylesheets loads itself once more (`components/admin/whole-styles.tsx`). */

/** `rules`: how many its sheet holds. A 404 leaves an empty sheet in Chromium and WebKit; null is no sheet at all. */
function link(rules: number | null) {
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.dataset.precedence = "next";
  Object.defineProperty(l, "sheet", { value: rules === null ? null : { cssRules: { length: rules } } });
  document.head.append(l);
}
const open = () => {
  const reload = vi.fn();
  render(<WholeStyles reload={reload} />);
  return reload;
};

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  cleanup();
  document.head.replaceChildren();
  vi.restoreAllMocks();
});

it("leaves a page with every stylesheet alone", () => {
  link(31);
  expect(open()).not.toHaveBeenCalled();
});

it.each([[0], [null]])("reloads once when one is missing (%s), and not again if that did not help", (rules) => {
  link(31);
  link(rules);
  expect(open()).toHaveBeenCalledTimes(1);
  cleanup();
  expect(open()).not.toHaveBeenCalled();
});

it("waits for the page to finish loading before it looks", () => {
  const state = vi.spyOn(document, "readyState", "get").mockReturnValue("interactive");
  link(0);
  const reload = open();
  expect(reload).not.toHaveBeenCalled();
  state.mockReturnValue("complete");
  fireEvent(window, new Event("load"));
  expect(reload).toHaveBeenCalledTimes(1);
});

it("does not reload where the browser keeps nothing, so it cannot loop", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  link(0);
  expect(open()).not.toHaveBeenCalled();
});
