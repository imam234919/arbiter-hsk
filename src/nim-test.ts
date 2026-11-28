// Quick NIM check: tries one scoring call and prints whether NIM answered
// or the rule fallback applies. Run: npx tsx src/nim-test.ts
// (Needs NVIDIA_NIM_API_KEY in env for a live call; without it, prints the
// fallback result — that is the expected outcome in this session.)
import { isNimAvailable, scoreWithNIM } from "./nim.js";

const res = await scoreWithNIM({
  pool: "USDT/WHSK",
  base: "WHSK",
  quote: "USDT",
  price: 78.1083,
  twap: 78.1083,
  driftPct: 0,
  liquidity: 1000000n,
  ruleAction: "HOLD",
  ruleScore: 60,
});
console.log("NIM available (key present):", isNimAvailable());
console.log("NIM result:", res ?? "null — rule-based fallback applies");
