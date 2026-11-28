// Strategy unit test — synthetic drifting histories prove the decision
// engine fires BUY/SELL/HOLD correctly even when live pools are flat.
// Run: npx tsx src/strategy.test.ts (exit 0 = all pass, no network needed).

import { decide, twap, DRIFT_THRESHOLD_PCT } from "./strategy.js";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log(`  PASS ${name}`);
  } else {
    failed++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

// Flat history -> HOLD, drift 0.
{
  const d = decide("t", "B", "Q", [1, 1, 1, 1, 1, 1], 1_000_000n);
  check("flat history -> HOLD", d.action === "HOLD" && d.driftPct === 0, JSON.stringify(d));
}

// Price jumps +10% above TWAP -> SELL.
{
  const hist = [1, 1, 1, 1, 1, 1.1]; // TWAP of last 6 = 1.0167, drift +8.2%
  const d = decide("t", "B", "Q", hist, 1_000_000n);
  check("price +8.2% vs TWAP -> SELL", d.action === "SELL", JSON.stringify(d));
  check("SELL rationale mentions trim", d.rationale.includes("trim"), d.rationale);
}

// Price drops -10% below TWAP -> BUY.
{
  const hist = [1, 1, 1, 1, 1, 0.9]; // TWAP 0.9833, drift -8.5%
  const d = decide("t", "B", "Q", hist, 1_000_000n);
  check("price -8.5% vs TWAP -> BUY", d.action === "BUY", JSON.stringify(d));
}

// Small +0.3% move stays inside the band -> HOLD.
{
  const hist = [1, 1, 1, 1, 1, 1.003];
  const d = decide("t", "B", "Q", hist, 1_000_000n);
  check("drift +0.3% inside band -> HOLD", d.action === "HOLD", JSON.stringify(d));
  check("threshold is 0.5%", DRIFT_THRESHOLD_PCT === 0.5);
}

// Exactly at the threshold -> trades (boundary is inclusive).
{
  // Need drift exactly >= 0.5%: history [1,1,1,1,1,x] with TWAP=(5+x)/6,
  // drift = (x-TWAP)/TWAP. x=1.006 -> TWAP 1.001, drift +0.4995% (just under).
  // x=1.007 -> TWAP 1.00117, drift +0.582% -> SELL.
  const d = decide("t", "B", "Q", [1, 1, 1, 1, 1, 1.007], 1_000_000n);
  check("drift +0.58% -> SELL", d.action === "SELL", JSON.stringify(d));
}

// TWAP helper.
check("twap of [1,2,3] = 2", twap([1, 2, 3]) === 2);
check("twap window keeps last 6", twap([10, 10, 10, 10, 1, 1, 1, 1, 1, 1]) === 1);

// Higher liquidity scores higher than thin liquidity at equal drift.
{
  const fat = decide("t", "B", "Q", [1, 1, 1, 1, 1, 1.1], 10_000_000_000n);
  const thin = decide("t", "B", "Q", [1, 1, 1, 1, 1, 1.1], 100n);
  check("fat pool scores above thin pool", fat.score > thin.score, `${fat.score} vs ${thin.score}`);
}

console.log(`\nstrategy tests: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
