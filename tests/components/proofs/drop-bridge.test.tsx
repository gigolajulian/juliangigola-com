import { afterEach, describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { render, screen } from "@testing-library/react";
import { useProofDrop } from "@/components/proofs/drop";

function Probe() {
  return <p>{useProofDrop().bridge ? "app" : "browser"}</p>;
}
const w = window as { leadsShell?: unknown };
afterEach(() => delete w.leadsShell);

describe("useProofDrop", () => {
  it("renders as a browser on the server even inside the app, so hydration matches", () => {
    w.leadsShell = { proofs: { state: async () => ({ root: "", key: "ok", paused: false, galleries: [] }), onState: () => () => {} } };
    expect(renderToString(<Probe />)).toContain("browser");
    render(<Probe />);
    expect(screen.getByText("app")).toBeTruthy();
  });
  it("stays a browser without the bridge", () => {
    render(<Probe />);
    expect(screen.getByText("browser")).toBeTruthy();
  });
});
