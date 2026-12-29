import { SHA256_HEX } from "./hash.ts";
import type { PinSet } from "./pins.ts";
import { isCanaryToolId } from "./canary.ts";
import type { QuarantineStore } from "./quarantine.ts";

/** Same four booleans as authority-engine `ToolFacts` (a test checks the shapes agree). */
export interface ToolFacts {
  isApproved: boolean;
  integrityMatch: boolean;
  isQuarantined: boolean;
  isCanary: boolean;
}

/**
 * ToolFacts plus both hashes for the audit record. The authority-engine builder copies only the
 * four booleans into the policy facts; read the hashes with `toolFactsFor` output directly when writing audit.
 */
export interface ToolFactsWithHashes extends ToolFacts {
  approvedHash?: string;
  presentedHash?: string;
}

export interface ToolIntegrityState {
  pins: PinSet;
  quarantine: QuarantineStore;
  /** Server-held session scope. Never taken from the agent. */
  scope: { sessionId: string; agentId: string };
}

/** Same result as authority-engine `failClosedToolFacts`. */
export const FAIL_CLOSED_FACTS: Readonly<ToolFacts> = Object.freeze({
  isApproved: false,
  integrityMatch: false,
  isQuarantined: false,
  isCanary: false,
});

const failClosed = (): ToolFactsWithHashes => ({ ...FAIL_CLOSED_FACTS });

/**
 * Pure read of pins and quarantine. Never throws; any error or odd input gives fail-closed facts.
 * Policy then BLOCKs: unapproved, mismatch, tool quarantine. Session quarantine is read by the
 * authority-engine builder from `sessionQuarantineFor`.
 */
export function toolFactsFor(toolId: string, presentedHash: string | undefined, state: ToolIntegrityState): ToolFactsWithHashes {
  try {
    if (typeof toolId !== "string" || toolId === "") return failClosed();
    const presented = typeof presentedHash === "string" && SHA256_HEX.test(presentedHash) ? presentedHash : undefined;
    const { agentId } = state.scope;
    const toolQuarantined = state.quarantine.isToolQuarantined(agentId, toolId);
    if (isCanaryToolId(toolId)) {
      return { isApproved: false, integrityMatch: false, isQuarantined: toolQuarantined, isCanary: true, ...(presented ? { presentedHash: presented } : {}) };
    }
    const approved = state.pins.ok ? state.pins.get(toolId) : undefined;
    const facts: ToolFactsWithHashes = {
      isApproved: approved !== undefined,
      integrityMatch: approved !== undefined && presented !== undefined && approved === presented,
      isQuarantined: toolQuarantined,
      isCanary: false,
    };
    if (approved !== undefined) facts.approvedHash = approved;
    if (presented !== undefined) facts.presentedHash = presented;
    return facts;
  } catch {
    return failClosed();
  }
}

/** Adapts to authority-engine `ToolFactsProvider` (toolId, presentedHash) for one request scope. */
export function toolFactsProvider(state: ToolIntegrityState): (toolId: string, presentedHash: string | undefined) => ToolFacts {
  return (toolId, presentedHash) => toolFactsFor(toolId, presentedHash, state);
}

/** Adapts to authority-engine `SessionQuarantineSource` for one agent. Errors read as quarantined (fail closed). */
export function sessionQuarantineFor(store: QuarantineStore, agentId: string): { isQuarantined(sessionId: string): boolean } {
  return {
    isQuarantined(sessionId: string): boolean {
      try {
        return store.isSessionQuarantined(sessionId, agentId);
      } catch {
        return true;
      }
    },
  };
}

