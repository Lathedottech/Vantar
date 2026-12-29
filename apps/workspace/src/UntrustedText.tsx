import { toDisplayText } from "./text/display-text.ts";

interface UntrustedTextProps {
  /** Ticket text, an agent report, a tool result, a knowledge base article: anything an agent or a requester wrote. */
  value: unknown;
  maxLength?: number;
}

/**
 * The only way to show untrusted text in the Workspace (B-016).
 * The text is passed as a React child, so React inserts it as a text node and never as HTML. The helper
 * makes hidden and direction-changing characters visible and bounds the length. Never insert
 * untrusted text as HTML, and never render it as a Markdown or HTML string.
 */
export function UntrustedText({ value, maxLength }: UntrustedTextProps) {
  return (
    <span className="untrusted-text" data-untrusted="true">
      {toDisplayText(value, maxLength)}
    </span>
  );
}
