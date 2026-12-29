import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Shell } from "../src/Shell.tsx";

afterEach(cleanup);

function setup(groups: unknown, pathname: string) {
  const onNavigate = vi.fn();
  const onSignOut = vi.fn();
  render(<Shell groups={groups} pathname={pathname} onNavigate={onNavigate} onSignOut={onSignOut} />);
  return { onNavigate, onSignOut };
}

const linkNames = () => screen.queryAllByRole("link").map((a) => a.textContent);

describe("[B-016] role-based navigation", () => {
  it("shows a Viewer the four screens", () => {
    setup(["Viewer"], "/decisions");
    expect(linkNames()).toEqual(expect.arrayContaining(["Agents", "Decisions", "Approvals", "Audit"]));
  });

  it("does not show an Approver the Agents link", () => {
    setup(["Approver"], "/decisions");
    expect(screen.queryByRole("link", { name: "Agents" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Approvals" })).not.toBeNull();
  });

  it("shows no navigation links to a user in no group, and says there is no access", () => {
    setup([], "/");
    expect(screen.queryByRole("navigation", { name: "Main" })?.querySelectorAll("a").length).toBe(0);
    expect(screen.getByRole("alert").textContent).toContain("does not have access");
  });

  it("treats a non-array groups claim as no groups", () => {
    setup("Admin", "/approvals");
    expect(screen.getByRole("alert").textContent).toContain("does not have access");
  });

  it("refuses a screen outside the role, even when the address is typed by hand", () => {
    setup(["Approver"], "/agents");
    expect(screen.getByRole("alert").textContent).toContain("does not have access");
    expect(screen.queryByRole("heading", { name: "Agents" })).toBeNull();
  });

  it("shows page not found for an unknown path", () => {
    setup(["Viewer"], "/nope");
    expect(screen.getByRole("heading", { name: "Page not found" })).not.toBeNull();
  });

  it("marks the current page, not by colour alone", () => {
    setup(["Viewer"], "/audit");
    expect(screen.getByRole("link", { name: "Audit" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Decisions" }).getAttribute("aria-current")).toBeNull();
  });

  it("shows the roles of the user", () => {
    setup(["Approver"], "/decisions");
    expect(screen.getByText("Approver")).not.toBeNull();
  });
});

describe("[B-016] navigation behaviour", () => {
  it("redirects the root to the first screen the role may open", () => {
    const { onNavigate } = setup(["Approver"], "/");
    expect(onNavigate).toHaveBeenCalledWith("/decisions", { replace: true });
  });

  it("does not redirect a user in no group", () => {
    const { onNavigate } = setup([], "/");
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("navigates in the page on a plain click", () => {
    const { onNavigate } = setup(["Viewer"], "/decisions");
    const click = fireEvent.click(screen.getByRole("link", { name: "Audit" }));
    expect(onNavigate).toHaveBeenCalledWith("/audit");
    expect(click).toBe(false); // default prevented
  });

  it("leaves modified clicks to the browser", () => {
    const { onNavigate } = setup(["Viewer"], "/decisions");
    const click = fireEvent.click(screen.getByRole("link", { name: "Audit" }), { ctrlKey: true });
    expect(onNavigate).not.toHaveBeenCalled();
    expect(click).toBe(true);
  });

  it("calls sign out", () => {
    const { onSignOut } = setup(["Viewer"], "/decisions");
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it("does not claim features that are not built", () => {
    setup(["Approver"], "/approvals");
    expect(screen.getByRole("main").textContent).toContain("not built yet");
  });
});
