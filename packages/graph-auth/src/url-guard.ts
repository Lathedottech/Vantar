import { GraphAuthError } from "./token-provider.ts";

export const REQUIRED_PREFIX = "/v1.0/";

function decodesTo(s: string): string[] {
  const forms = [s];
  let cur = s;
  for (let i = 0; i < 3; i++) {
    try {
      const next = decodeURIComponent(cur);
      if (next === cur) break;
      forms.push(next);
      cur = next;
    } catch {
      forms.push("%"); // undecodable: treat as hostile
      break;
    }
  }
  return forms;
}

/** Builds the request URL from a caller path, or throws GraphAuthError. Callers never supply a host. */
export function buildGraphUrl(base: URL, path: unknown): string {
  if (typeof path !== "string" || path.length === 0 || path.length > 2048) throw new GraphAuthError("INTERNAL", "PATH_REFUSED");
  if (!path.startsWith(REQUIRED_PREFIX)) throw new GraphAuthError("INTERNAL", "PATH_REFUSED");
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\#@]/.test(path)) throw new GraphAuthError("INTERNAL", "PATH_REFUSED");
  for (const f of decodesTo(path)) {
    if (/%2f|%5c|%00/i.test(f)) throw new GraphAuthError("INTERNAL", "PATH_REFUSED");
    if (f.includes("..") || f.includes("//") || f.includes("\\") || f === "%" || f.includes("://")) {
      throw new GraphAuthError("INTERNAL", "PATH_REFUSED");
    }
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(f)) throw new GraphAuthError("INTERNAL", "PATH_REFUSED");
  }
  const basePath = base.pathname.replace(/\/$/, "");
  const url = new URL(`${base.origin}${basePath}${path}`);
  if (url.origin !== base.origin || !url.pathname.startsWith(`${basePath}${REQUIRED_PREFIX}`)) {
    throw new GraphAuthError("INTERNAL", "PATH_REFUSED");
  }
  return url.toString();
}
