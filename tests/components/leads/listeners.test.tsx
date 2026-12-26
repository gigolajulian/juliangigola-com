import * as React from "react";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useReport } from "@/components/admin/editor/use-report";
import { useLeadHistory } from "@/components/leads/swipe-back";
import { useTriageKeys } from "@/components/leads/triage";

/* A key, a Back or an event can land right after the page changes, before React runs its passive effects.
   Every listener that reads state must already be the new one then. */

/** `fire` runs with the new page drawn and the passive effects still to come. */
const inTheGap = (fire: () => void, on: unknown) => React.useLayoutEffect(fire, [on]); // eslint-disable-line react-hooks/exhaustive-deps, react-hooks/rules-of-hooks

afterEach(() => vi.restoreAllMocks());

describe("right after the page changes", () => {
  it("Done puts off the row the page now has selected", () => {
    const done = vi.fn(() => false);
    const no = vi.fn(() => false);
    const { rerender } = renderHook(
      ({ id }) => {
        useTriageKeys({ ids: ["a", "b"], on: true, sel: { id, at: id === "a" ? 0 : 1 }, setSel: vi.fn(), open: vi.fn(), done, snooze: no, canWait: no, undo: vi.fn(), home: { current: null } });
        inTheGap(() => {
          if (id === "b") dispatchEvent(new KeyboardEvent("keydown", { key: "e" }));
        }, id);
      },
      { initialProps: { id: "a" } },
    );
    rerender({ id: "b" });
    expect(done.mock.calls).toEqual([["b"]]);
  });

  it("Back closes the page that has just come up, by its own way back", () => {
    vi.spyOn(history, "pushState").mockImplementation(() => {});
    const [was, now] = [vi.fn(), vi.fn()];
    const { rerender } = renderHook(
      ({ open }: { open: string | null }) => {
        useLeadHistory(true, open, open ? now : was);
        inTheGap(() => {
          if (open) dispatchEvent(new PopStateEvent("popstate"));
        }, open);
      },
      { initialProps: { open: null as string | null } },
    );
    act(() => rerender({ open: "a" }));
    expect(was).not.toHaveBeenCalled();
    expect(now).toHaveBeenCalledTimes(1);
  });

  it("the desk already knows the site editor holds an edit", () => {
    let dirty = false;
    const seen: boolean[] = [];
    const { rerender } = renderHook(
      ({ edited }) => {
        useReport(edited, edited, (d) => void (dirty = d));
        inTheGap(() => void seen.push(dirty), edited);
      },
      { initialProps: { edited: false } },
    );
    rerender({ edited: true });
    expect(seen).toEqual([false, true]);
  });
});

/* So the next one is caught here and not by a flaky test: a listener added in a passive effect misses what
   lands before it, or answers with the state from before. `[]` reads no state. The rest read none either: */
const STEADY: Record<string, string> = {
  "leads/desk.tsx": "[load, openAsked]", // both made once; what they read is in refs
  "leads/invoice.tsx": "[setCrop]", // a state setter
  "leads/pull-refresh.tsx": "[refresh, enabled]", // `run` is made once, `enabled` is a ref
  "leads/desk-calendar/grid.tsx": "[root]", // reads through an effect event
  "leads/color.tsx": "[on, root]", // the lean of a card, from the pointer alone
  "admin/editor/use-found-field.ts": "[wanted]", // takes a mark off the field it was put on
};

/** Each passive effect that adds a listener, as its dependencies. */
function passiveListeners(src: string) {
  const out: string[] = [];
  for (const m of src.matchAll(/React\.useEffect\(/g)) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; depth && i < src.length; i++) depth += src[i] === "(" ? 1 : src[i] === ")" ? -1 : 0;
    const body = src.slice(m.index, i);
    if (/addEventListener\(/.test(body)) out.push(/(\[[^\]]*\]),?\s*\)$/.exec(body)?.[1] ?? "every render");
  }
  return out;
}

describe("the desk's listeners", () => {
  it("reads a passive listener's dependencies", () => {
    const bad = (deps: string) => `React.useEffect(() => { const on = () => f(x); addEventListener("k", on); return () => g(on); }${deps});`;
    expect(passiveListeners(bad(", [x]") + bad("") + bad(", []"))).toEqual(["[x]", "every render", "[]"]);
    expect(passiveListeners(bad(", [x]").replace("useEffect", "useLayoutEffect"))).toEqual([]);
  });

  it("are in place before the page can be used", () => {
    const root = join(process.cwd(), "components");
    const files = ["leads", "desk", "admin"].flatMap((d) =>
      readdirSync(join(root, d), { recursive: true, encoding: "utf8" })
        .filter((f) => /\.tsx?$/.test(f))
        .map((f) => `${d}/${f.replaceAll("\\", "/")}`),
    );
    const late = files.flatMap((f) =>
      passiveListeners(readFileSync(join(root, f), "utf8"))
        .filter((deps) => deps !== "[]" && deps !== STEADY[f])
        .map((deps) => `${f} ${deps}: use React.useLayoutEffect`),
    );
    expect(late).toEqual([]);
  });
});
