// Display text for untrusted strings: ticket text, agent reports, tool results, knowledge base articles (B-016).
//
// This does NOT escape HTML. The renderer must still insert the result as a text node (React children
// or textContent), never as HTML. What this adds is what escaping cannot do: it makes characters that
// are invisible, or that reorder text, visible, so an approver cannot be misled about a target
// (for example a device name that hides a zero-width space, or a right-to-left override), and it
// bounds the length. It does not detect look-alike letters from other scripts. Trade-off: the zero-width
// joiner inside some emoji sequences is marked too, which is acceptable for approval and audit screens.

export const DEFAULT_MAX_LENGTH = 2000;
export const TRUNCATION_SUFFIX = "…[truncated]";

// Controls except tab and newline, DEL and C1, soft hyphen, Arabic letter mark, Mongolian vowel separator,
// zero-width and direction marks (200B-200F), line and paragraph separators and bidi embeddings (2028-202E),
// word joiner through deprecated format characters (2060-206F), BOM, interlinear annotation marks,
// lone surrogates, and the invisible Unicode tag block used to hide text.
const HIDDEN =
  /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB\uD800-\uDFFF\u{E0000}-\u{E007F}]/gu;

function mark(char: string): string {
  const code = char.codePointAt(0) ?? 0;
  return `⟦U+${code.toString(16).toUpperCase().padStart(4, "0")}⟧`;
}

/**
 * Returns plain display text for any value.
 * - Strings, numbers, bigints and booleans become text. Everything else (null, objects, arrays,
 *   functions) becomes an empty string, and no object is ever stringified.
 * - Hidden and direction-changing characters are replaced by a visible marker such as ⟦U+202E⟧.
 * - Text longer than `maxLength` code points is cut, and the suffix is added. Markers can make the
 *   result longer than `maxLength`, because the cut is applied before they are inserted.
 */
export function toDisplayText(value: unknown, maxLength: number = DEFAULT_MAX_LENGTH): string {
  let text: string;
  if (typeof value === "string") text = value;
  else if (typeof value === "number" || typeof value === "bigint" || typeof value === "boolean") text = String(value);
  else return "";

  const limit = Number.isSafeInteger(maxLength) && maxLength > 0 ? maxLength : DEFAULT_MAX_LENGTH;

  text = text.replace(/\r\n/g, "\n");

  const chars = Array.from(text);
  const truncated = chars.length > limit;
  if (truncated) text = chars.slice(0, limit).join("");

  text = text.replace(HIDDEN, mark);
  return truncated ? text + TRUNCATION_SUFFIX : text;
}
