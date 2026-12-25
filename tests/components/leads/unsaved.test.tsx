import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { UnsavedProvider, useUnsaved, useUnsavedDesk } from "@/components/leads/unsaved";

function Form() {
  const [text, setText] = React.useState("");
  useUnsaved(text);
  return <input value={text} onChange={(e) => setText(e.target.value)} />;
}
function Desk() {
  const unsaved = useUnsavedDesk();
  return (
    <UnsavedProvider value={unsaved}>
      <Form />
      <p>{unsaved.any ? "held" : "free"}</p>
    </UnsavedProvider>
  );
}

const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const was = env.IS_REACT_ACT_ENVIRONMENT;
const box = document.createElement("div");
const root = createRoot(box);
beforeEach(() => void document.body.append(box));
afterEach(() => {
  env.IS_REACT_ACT_ENVIRONMENT = true;
  act(() => root.unmount());
  env.IS_REACT_ACT_ENVIRONMENT = was;
  box.remove();
});

it("holds text from the keystroke itself, not a moment later", async () => {
  env.IS_REACT_ACT_ENVIRONMENT = true;
  await act(async () => root.render(<Desk />));
  // As in the browser: nothing here waits for the effects React leaves for later.
  env.IS_REACT_ACT_ENVIRONMENT = false;
  const input = box.querySelector("input")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Hi");
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await Promise.resolve();
  expect(box.querySelector("p")!.textContent).toBe("held");
});
