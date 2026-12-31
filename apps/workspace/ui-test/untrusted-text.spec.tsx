import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { UntrustedText } from "../src/UntrustedText.tsx";

afterEach(cleanup);

const PLANTED = [
  "<script>window.__pwned = 1</script>",
  '<img src="x" onerror="window.__pwned = 1">',
  '"><svg onload="window.__pwned = 1">',
  "<a href=\"javascript:window.__pwned=1\">click</a>",
  "<iframe srcdoc=\"<script>window.__pwned=1</script>\"></iframe>",
];

describe("[B-016] untrusted text is shown as text and never runs", () => {
  for (const text of PLANTED) {
    it(`renders ${JSON.stringify(text).slice(0, 40)} as characters`, () => {
      const { container } = render(<UntrustedText value={text} />);
      // The characters are all there, as text.
      expect(container.textContent).toBe(text);
      // No element was created from them.
      expect(container.querySelector("script, img, svg, a, iframe")).toBeNull();
      expect(container.querySelectorAll("*").length).toBe(1);
      // The HTML shows the characters escaped.
      expect(container.innerHTML).not.toContain("<script");
      expect(container.innerHTML).toContain("&lt;");
      expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
    });
  }

  it("keeps untrusted text inside its own element, with no attributes taken from the text", () => {
    const { container } = render(<UntrustedText value={'" onmouseover="window.__pwned=1'} />);
    const span = container.firstElementChild;
    expect(span?.getAttributeNames().sort()).toEqual(["class", "data-untrusted"]);
  });

  it("makes a right-to-left override visible", () => {
    const { container } = render(<UntrustedText value={"ACME\u202E-884"} />);
    expect(container.textContent).toBe("ACME⟦U+202E⟧-884");
  });

  it("shows nothing for an object, and never calls its toString", () => {
    let called = false;
    const trap = { toString: () => ((called = true), "<b>x</b>") };
    const { container } = render(<UntrustedText value={trap} />);
    expect(container.textContent).toBe("");
    expect(called).toBe(false);
  });

  it("cuts very long text", () => {
    const { container } = render(<UntrustedText value={"a".repeat(50)} maxLength={10} />);
    expect(container.textContent).toBe("a".repeat(10) + "…[truncated]");
  });
});
