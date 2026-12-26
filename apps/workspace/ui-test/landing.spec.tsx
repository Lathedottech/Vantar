import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Landing } from "../src/Landing.tsx";

afterEach(cleanup);

describe("[B-025] landing page", () => {
  it("states the thesis in one h1 and a tagline", () => {
    render(<Landing />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByText(/Declared permissions are not effective authority/)).not.toBeNull();
  });

  it("lists the three decisions", () => {
    render(<Landing />);
    const section = screen.getByRole("region", { name: "The three decisions" });
    for (const name of ["ALLOW", "REQUIRE_APPROVAL", "BLOCK"]) {
      expect(section.textContent).toContain(name);
    }
  });

  it("lists the three ACME scenarios with their decisions", () => {
    render(<Landing />);
    const section = screen.getByRole("region", { name: "The ACME Corp demonstration" });
    const cards = section.querySelectorAll("li");
    expect(cards).toHaveLength(3);
    expect(cards[0]?.textContent).toContain("ALLOW");
    expect(cards[1]?.textContent).toContain("REQUIRE_APPROVAL");
    expect(cards[2]?.textContent).toContain("BLOCK");
  });

  it("links to the sign-in form and has no form, input or button of its own", () => {
    const { container } = render(<Landing />);
    const links = screen.getAllByRole("link", { name: "Sign in to the Workspace" });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link.getAttribute("href")).toBe("#sign-in");
    expect(container.querySelector("form, input, button")).toBeNull();
  });

  it("says which parts are not built yet", () => {
    render(<Landing />);
    const status = screen.getByRole("region", { name: "Project status" });
    expect(status.textContent).toContain("Still in development");
    expect(status.textContent).toContain("There is no public sign-up");
  });

  it("holds no tenant, account or key values", () => {
    const { container } = render(<Landing />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/\b\d{12}\b/);
    expect(text).not.toMatch(/AKIA[0-9A-Z]{12,}/);
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
  });
});
