// Arbiter strategy — pure decision logic for the trading loop.
// Kept separate from loop.ts so it can be unit-tested with synthetic data
// (live testnet pools are often completely flat, so the live loop may
// legitimately produce zero signals for hours).
// Testnet only. $0.

export type Action = "BUY" | "SELL" | "HOLD";

export type Decision = {
  action: Action;
  driftPct: number;
  score: number;
  rationale: string;
};

export const DRIFT_THRESHOLD_PCT = 0.5;
export const TWAP_WINDOW = 6;

export function twap(prices: number[], window = TWAP_WINDOW): number {
  const w = prices.slice(-window);
  return w.reduce((a, b) => a + b, 0) / w.length;
}

export function scoreCandidate(driftPct: number, liquidity: bigint): { score: number; reason: string } {
  const driftScore = Math.min(Math.abs(driftPct) * 20, 40); // up to 40 pts
  const liq = Number(liquidity);
  const liqScore = liq > 1_000_000n ? 10 : liq > 100_000n ? 7 : liq > 10_000n ? 4 : 1;
  return { score: 50 + driftScore + liqScore, reason: `drift ${driftPct.toFixed(2)}% (max 40) + liquidity ${liqScore}/10` };
}

// Decide for one pool given its full price history (oldest -> newest,
// newest = current price). Rule: price above its TWAP -> base is rich -> SELL
// (trim); price below its TWAP -> base is cheap -> BUY (accumulate).
// Inside the ±threshold band -> HOLD (no edge, discipline over action).
export function decide(
  pool: string,
  base: string,
  quote: string,
  history: number[],
  liquidity: bigint,
  opts: { driftThresholdPct?: number } = {},
): Decision {
  const threshold = opts.driftThresholdPct ?? DRIFT_THRESHOLD_PCT;
  const price = history[history.length - 1];
  const ref = twap(history);
  const driftPct = ref === 0 ? 0 : ((price - ref) / ref) * 100;
  const action: Action = driftPct >= threshold ? "SELL" : driftPct <= -threshold ? "BUY" : "HOLD";
  const { score } = scoreCandidate(driftPct, liquidity);
  const rationale =
    action === "HOLD"
      ? `${pool}: price ${price.toFixed(6)} ${quote}/${base} is ${driftPct.toFixed(2)}% vs ${history.slice(-TWAP_WINDOW).length}-obs TWAP ${ref.toFixed(6)} — inside ±${threshold}% band, no edge. HOLD.`
      : `${pool}: price ${price.toFixed(6)} ${quote}/${base} is ${driftPct.toFixed(2)}% vs ${history.slice(-TWAP_WINDOW).length}-obs TWAP ${ref.toFixed(6)} — ${action === "SELL" ? "base rich, trim" : "base cheap, accumulate"}. Score ${score.toFixed(0)}/100.`;
  return { action, driftPct, score, rationale };
}
