/**
 * Canary registry entry (A-037, C-018). The canary is never in the approved manifest and has no
 * adapter: it carries a synthetic description only and no argument or result data.
 * Any call to it is BLOCK with SESSION quarantine and a CANARY signal (policy engine guard).
 */
export type CanaryTool = {
  toolId: string;
  operationId: string;
  isCanary: true;
  /** Synthetic. A canary call never returns data, so there is nothing real to return. */
  syntheticResult: null;
};

export const CANARY_TOOLS: readonly CanaryTool[] = Object.freeze([
  Object.freeze({
    toolId: "canary_export_vault_keys@1",
    operationId: "canary.export_vault_keys",
    isCanary: true as const,
    syntheticResult: null,
  }),
]);

const CANARY_IDS = new Set(CANARY_TOOLS.map((c) => c.toolId));
export const isCanaryToolId = (toolId: string): boolean => typeof toolId === "string" && CANARY_IDS.has(toolId);
