import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { LockedGate } from "@/components/desk/sign-in";
import { swScope } from "@/components/leads/setup";

describe("LockedGate", () => {
  it("asks for the Access sign-in again, never a pasted key, and scopes the worker to the desk", () => {
    render(<LockedGate desk="Leads" />);
    expect(screen.getByRole("button", { name: "Sign in again" })).toBeTruthy();
    expect(screen.queryByLabelText(/Admin key or GitHub token/)).toBeNull();
    expect(swScope()).toBe("/admin/leads");
  });
});
