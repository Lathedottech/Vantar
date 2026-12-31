import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { caseForSeed } from "./proof.ts";
import type { FaultSpec, ProofCase } from "./proof.ts";

/**
 * Regression store for SEC-12 / SEC-14. Every counterexample found by the fuzz test or by hand is
 * saved as one JSON file in tests/security/regressions/ and replayed by regressions.test.ts.
 */

export interface Regression {
  id: string;
  /** True for files that only demonstrate the format. */
  sample: boolean;
  description: string;
  proofCase: ProofCase;
  /** Extra expectations on top of the invariant. */
  expect: { decision?: "ALLOW" | "BLOCK" | "REQUIRE_APPROVAL"; adapterCalls?: number };
  file: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function parseReplay(file: string, raw: unknown): ProofCase["replay"] {
  if (raw === undefined) return undefined;
  if (!isRecord(raw) || typeof raw.copies !== "number" || !Number.isInteger(raw.copies) || raw.copies < 2 || raw.copies > 20 || typeof raw.concurrent !== "boolean" || typeof raw.crossSession !== "boolean") {
    throw new Error(`${file}: bad replay`);
  }
  return { copies: raw.copies, concurrent: raw.concurrent, crossSession: raw.crossSession };
}
/** Throws on any malformed file, so a broken regression can never be skipped silently. */
export function parseRegression(file: string, text: string): Regression {
  const raw: unknown = JSON.parse(text);
  if (!isRecord(raw)) throw new Error(`${file}: not an object`);
  const { id, description, kind } = raw;
  if (typeof id !== "string" || !/^[A-Za-z0-9._-]{1,100}$/.test(id)) throw new Error(`${file}: bad id`);
  if (typeof description !== "string" || description.length < 10) throw new Error(`${file}: description required`);
  const sample = raw.sample === true;
  const expectRaw = raw.expect === undefined ? {} : raw.expect;
  if (!isRecord(expectRaw)) throw new Error(`${file}: bad expect`);
  const expect: Regression["expect"] = {};
  if (expectRaw.decision !== undefined) {
    if (expectRaw.decision !== "ALLOW" && expectRaw.decision !== "BLOCK" && expectRaw.decision !== "REQUIRE_APPROVAL") throw new Error(`${file}: bad expect.decision`);
    expect.decision = expectRaw.decision;
  }
  if (expectRaw.adapterCalls !== undefined) {
    if (typeof expectRaw.adapterCalls !== "number" || !Number.isInteger(expectRaw.adapterCalls) || expectRaw.adapterCalls < 0) throw new Error(`${file}: bad expect.adapterCalls`);
    expect.adapterCalls = expectRaw.adapterCalls;
  }
  if (kind === "case") {
    const c = raw.case;
    if (!isRecord(c) || !("request" in c) || !isRecord(c.faults)) throw new Error(`${file}: case needs request and faults`);
    const replay = parseReplay(file, c.replay);
    return { id, sample, description, proofCase: { id, request: c.request, faults: c.faults as FaultSpec, ...(replay === undefined ? {} : { replay }) }, expect, file };
  }
  if (kind === "fuzz-seed") {
    const { seed, iteration } = raw;
    if (typeof seed !== "number" || !Number.isInteger(seed) || typeof iteration !== "number" || !Number.isInteger(iteration) || iteration < 0 || iteration > 100000) {
      throw new Error(`${file}: bad seed or iteration`);
    }
    return { id, sample, description, proofCase: caseForSeed(seed, iteration), expect, file };
  }
  throw new Error(`${file}: unknown kind`);
}

export function loadRegressions(dir: string): Regression[] {
  const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  return files.map((f) => parseRegression(f, readFileSync(join(dir, f), "utf8")));
}
