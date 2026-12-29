import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Landing } from "../src/Landing.tsx";

beforeAll(() => {
  // jsdom has neither. Reduced motion is reported as on, so the chat text shows at once.
  vi.stubGlobal("IntersectionObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: true,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
});
afterEach(cleanup);

describe("[B-025] landing page", () => {
  it("has one h1 with the headline", () => {
    render(<Landing />);
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toContain("Execution.");
  });

  it("every section link points to an element on the page", () => {
    const { container } = render(<Landing />);
    const hrefs = [...container.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute("href") ?? "");
    for (const href of hrefs.filter((h) => h !== "#sign-in")) {
      expect(container.querySelector(href), href).not.toBeNull();
    }
  });

  it("links to the sign-in form", () => {
    render(<Landing />);
    const links = screen.getAllByRole("link", { name: "Open the App" });
    expect(links.length).toBe(2);
    for (const link of links) expect(link.getAttribute("href")).toBe("#sign-in");
  });

  it("labels the mockup as an illustration and says what is not built", () => {
    const { container } = render(<Landing />);
    expect(container.textContent).toContain("Illustrative preview with sample data");
    expect(container.textContent).toContain("in development");
    expect(container.textContent).toContain("Video coming soon");
  });

  it("opens the video dialog and closes it with Escape", () => {
    render(<Landing />);
    fireEvent.click(screen.getByRole("button", { name: "Open the project video" }));
    expect(screen.getByRole("dialog")).not.toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("holds no account or key values and loads images from this site only", () => {
    const { container } = render(<Landing />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/\b\d{12}\b/);
    expect(text).not.toMatch(/AKIA[0-9A-Z]{12,}/);
    for (const img of container.querySelectorAll("img")) expect(img.getAttribute("src")).toMatch(/^\//);
  });
});