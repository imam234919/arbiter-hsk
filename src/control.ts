// Arbiter control plane — shared types, defaults and validation.
// The operator (dashboard / control server) writes data/control.json; the
// trading loop reads it at the start of EVERY cycle. The file is the whole
// interface: no sockets, no extra process to keep alive between loop runs.
// The loop NEVER trusts the file blindly — every value is clamped again
// in the loop (defense in depth), and the on-chain Vault caps are the
// final hard limit: no control can ever exceed maxTradeSize 0.01 WHSK.
// Testnet only. $0.

import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";

export const CONTROL_FILE = "data/control.json";
export const CONTROL_LOG_FILE = "data/control-log.jsonl";

// Hard limits — MUST match the on-chain Vault V2 caps (see
// contracts/ArbiterVaultV2.sol). The control plane can only tighten.
export const VAULT_MAX_TRADE_SIZE = 0.01; // WHSK, on-chain maxTradeSize
export const MIN_TRADE_SIZE = 0.0001;
export const MIN_DRIFT_THRESHOLD_PCT = 0.1;
export const MAX_DRIFT_THRESHOLD_PCT = 5.0;

export type Override = "NONE" | "HOLD" | "BUY" | "SELL";

export type ControlState = {
  paused: boolean;
  driftThresholdPct: number;
  tradeSizeBase: number;
  override: Override;
  updatedAt: string;
  updatedBy: string;
};

export const DEFAULT_CONTROL: ControlState = {
  paused: false,
  driftThresholdPct: 0.5,
  tradeSizeBase: 0.001,
  override: "NONE",
  updatedAt: new Date(0).toISOString(),
  updatedBy: "default",
};

export type ControlLogEntry = {
  ts: string;
  actor: string;
  kind: "control" | "note";
  summary: string;
};

export function loadControl(): ControlState {
  try {
    if (!existsSync(CONTROL_FILE)) return { ...DEFAULT_CONTROL };
    const raw = JSON.parse(readFileSync(CONTROL_FILE, "utf8")) as Partial<ControlState>;
    return clampControl({ ...DEFAULT_CONTROL, ...raw });
  } catch {
    return { ...DEFAULT_CONTROL };
  }
}

/** Validate + clamp a control state. Invalid values are rejected by the
 *  server (validateControl returns errors); the loop clamps silently. */
export function clampControl(c: ControlState): ControlState {
  return {
    paused: c.paused === true,
    driftThresholdPct: clampNumber(
      c.driftThresholdPct,
      MIN_DRIFT_THRESHOLD_PCT,
      MAX_DRIFT_THRESHOLD_PCT,
      DEFAULT_CONTROL.driftThresholdPct,
    ),
    tradeSizeBase: clampNumber(
      c.tradeSizeBase,
      MIN_TRADE_SIZE,
      VAULT_MAX_TRADE_SIZE,
      DEFAULT_CONTROL.tradeSizeBase,
    ),
    override:
      c.override === "HOLD" || c.override === "BUY" || c.override === "SELL" ? c.override : "NONE",
    updatedAt: typeof c.updatedAt === "string" ? c.updatedAt : new Date().toISOString(),
    updatedBy: typeof c.updatedBy === "string" ? c.updatedBy : "unknown",
  };
}

function clampNumber(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === "number" && Number.isFinite(v) ? v : fallback;
  return Math.min(max, Math.max(min, n));
}

/** Strict validation for the control server: returns a list of problems
 *  (empty = valid). Out-of-range values are ERRORS here, not silently
 *  clamped, so the operator sees exactly why a change was refused. */
export function validateControlPatch(patch: Record<string, unknown>): string[] {
  const errors: string[] = [];
  if ("paused" in patch && typeof patch.paused !== "boolean") {
    errors.push("paused must be true or false");
  }
  if ("driftThresholdPct" in patch) {
    const v = patch.driftThresholdPct;
    if (typeof v !== "number" || !Number.isFinite(v)) errors.push("driftThresholdPct must be a number");
    else if (v < MIN_DRIFT_THRESHOLD_PCT || v > MAX_DRIFT_THRESHOLD_PCT) {
      errors.push(`driftThresholdPct must be between ${MIN_DRIFT_THRESHOLD_PCT} and ${MAX_DRIFT_THRESHOLD_PCT}`);
    }
  }
  if ("tradeSizeBase" in patch) {
    const v = patch.tradeSizeBase;
    if (typeof v !== "number" || !Number.isFinite(v)) errors.push("tradeSizeBase must be a number");
    else if (v < MIN_TRADE_SIZE) errors.push(`tradeSizeBase must be at least ${MIN_TRADE_SIZE}`);
    else if (v > VAULT_MAX_TRADE_SIZE) {
      errors.push(
        `tradeSizeBase ${v} exceeds the on-chain Vault maxTradeSize ${VAULT_MAX_TRADE_SIZE} WHSK — refused`,
      );
    }
  }
  if ("override" in patch) {
    const v = patch.override;
    if (v !== "NONE" && v !== "HOLD" && v !== "BUY" && v !== "SELL") {
      errors.push('override must be one of NONE, HOLD, BUY, SELL');
    }
  }
  return errors;
}

export function saveControl(c: ControlState): void {
  mkdirSync("data", { recursive: true });
  writeFileSync(CONTROL_FILE, JSON.stringify(c, null, 2));
}

/** Append one line to the operator command log (shown in the dashboard as
 *  the "operator chat"). The log is local-only (data/ is gitignored). */
export function appendControlLog(entry: ControlLogEntry): void {
  mkdirSync("data", { recursive: true });
  appendFileSync(CONTROL_LOG_FILE, JSON.stringify(entry) + "\n");
}

export function loadControlLog(limit = 20): ControlLogEntry[] {
  try {
    if (!existsSync(CONTROL_LOG_FILE)) return [];
    const lines = readFileSync(CONTROL_LOG_FILE, "utf8").trim().split("\n").filter(Boolean);
    return lines
      .slice(-limit)
      .map((l) => {
        try {
          return JSON.parse(l) as ControlLogEntry;
        } catch {
          return null;
        }
      })
      .filter((e): e is ControlLogEntry => e !== null);
  } catch {
    return [];
  }
}

export function describeControl(c: ControlState): string {
  return (
    `paused=${c.paused} driftThreshold=${c.driftThresholdPct}% ` +
    `tradeSize=${c.tradeSizeBase} override=${c.override}`
  );
}
