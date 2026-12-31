import { canonicalHash } from "../../../packages/tool-registry/src/canonical-json.ts";

/**
 * The served definition, as hashed by C-014 (`packages/tool-registry`) and presented by the
 * MCP server (C-029). One hash rule only: this calls the registry's canonicalHash
 * (canonical JSON, SHA-256, provisional until D-052).
 */
export type ToolDefinitionInput = {
  name: string;
  description: string;
  inputSchema: unknown;
  annotations: unknown;
  version: number;
};

export const SHA256_HEX = /^[a-f0-9]{64}$/;

/** Lowercase hex SHA-256 of the canonical JSON of the definition. Throws on non-canonical input. */
export function hashToolDefinition(definition: ToolDefinitionInput): string {
  return canonicalHash(definition);
}

/** Never throws. Returns undefined when the definition cannot be canonicalized. */
export function tryHashToolDefinition(definition: unknown): string | undefined {
  try {
    return canonicalHash(definition);
  } catch {
    return undefined;
  }
}
