// Configuration for the local stub dev server only (FP-04: environment reads live in config modules).

export interface DevServerConfig {
  token: string;
  port: number;
  host: string;
}

/** Returns null when MCP_DEV_TOKEN is missing or not a well-formed session token. */
export function readDevServerConfig(argv: string[] = process.argv.slice(2)): DevServerConfig | null {
  const token = process.env.MCP_DEV_TOKEN ?? "";
  if (!/^vst_[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return { token, port: Number(argv[0] ?? 8787), host: argv[1] ?? "127.0.0.1" };
}
