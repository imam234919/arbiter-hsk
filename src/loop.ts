// Arbiter loop v1 — paper trading on live HSKSwap testnet prices.
// Polls the three verified pools, computes a TWAP/drift signal per pool,
// scores candidates with a written rationale, and PAPER-trades the best
// signal (one trade per cycle max). No on-chain execution: the testnet
// SwapRouter02 address is still unverified and live swaps are Day-3 work.
// The paper side mirrors the Vault's caps (max trade 0.01, daily loss 0.02).
//
// Usage: npm run loop -- --iterations 12 --interval 15
// State: data/observations.jsonl, data/decisions.jsonl, data/paper-portfolio.json
// Testnet only. $0.

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { POOLS } from "./config.js";
import { readAllPools, type PoolQuote } from "./pools.js";
import { decide, DRIFT_THRESHOLD_PCT, TWAP_WINDOW, twap } from "./strategy.js";
import { isNimAvailable, scoreWithNIM } from "./nim.js";

const DATA_DIR = "data";
const OBS_FILE = `${DATA_DIR}/observations.jsonl`;
const DECISIONS_FILE = `${DATA_DIR}/decisions.jsonl`;
const PORTFOLIO_FILE = `${DATA_DIR}/paper-portfolio.json`;

// Paper-trading parameters (mirror the on-chain Vault caps).
const TRADE_SIZE_BASE = 0.001; // base tokens per paper trade (Vault max is 0.01)
const PAPER_DAILY_LOSS_LIMIT = 0.02; // base units, same conservative definition as the Vault
const PAPER_START: Record<string, number> = {
  WHSK: 0.05,
  USDT: 5,
  dHSK: 0.05,
  dUSDT: 5,
  mWHSK: 0.05,
  mUSDT: 5,
};

type Portfolio = Record<string, number>;

function parseArgs(): { iterations: number; intervalSec: number } {
  const args = process.argv.slice(2);
  const get = (flag: string, def: number) => {
    const i = args.indexOf(flag);
    return i >= 0 && args[i + 1] ? Number(args[i + 1]) : def;
  };
  return { iterations: get("--iterations", 6), intervalSec: get("--interval", 10) };
}

function loadPortfolio(): Portfolio {
  if (existsSync(PORTFOLIO_FILE)) {
    return JSON.parse(readFileSync(PORTFOLIO_FILE, "utf8")) as Portfolio;
  }
  return { ...PAPER_START };
}

function savePortfolio(p: Portfolio) {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(PORTFOLIO_FILE, JSON.stringify(p, null, 2));
}

function loadHistory(): Record<string, number[]> {
  const hist: Record<string, number[]> = {};
  if (!existsSync(OBS_FILE)) return hist;
  for (const line of readFileSync(OBS_FILE, "utf8").trim().split("\n")) {
    if (!line) continue;
    try {
      const o = JSON.parse(line) as { pool: string; priceQuotePerBase: number };
      (hist[o.pool] ??= []).push(o.priceQuotePerBase);
    } catch {
      // ignore a torn last line
    }
  }
  return hist;
}

// Which token of a pool is the HSK-variant "base" and which is the USDT "quote"?
function baseAndQuote(q: PoolQuote): { base: string; quote: string; quotePerBase: number } {
  const poolCfg = POOLS.find((p) => p.label === q.pool)!;
  const baseIsToken0 = poolCfg.token0.symbol.includes("HSK");
  const base = baseIsToken0 ? poolCfg.token0.symbol : poolCfg.token1.symbol;
  const quote = baseIsToken0 ? poolCfg.token1.symbol : poolCfg.token0.symbol;
  const quotePerBase = baseIsToken0 ? q.price1per0 : (q.price0per1 ?? 0);
  return { base, quote, quotePerBase };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const { iterations, intervalSec } = parseArgs();
  mkdirSync(DATA_DIR, { recursive: true });
  const portfolio = loadPortfolio();
  const history = loadHistory();
  const today = new Date().toISOString().slice(0, 10);
  let paperBaseSpent = 0;
  let paperBaseReceived = 0;
  let trades = 0;
  let signals = 0;

  console.log(`Arbiter loop v1 — ${iterations} cycles x ${intervalSec}s, TWAP window ${TWAP_WINDOW}, threshold ±${DRIFT_THRESHOLD_PCT}%`);
  console.log(`NIM rationale: ${isNimAvailable() ? "available (key present)" : "UNAVAILABLE — rule-based fallback (no key in this session)"}`);
  console.log(`Paper portfolio start: ${JSON.stringify(portfolio)}`);

  for (let cycle = 1; cycle <= iterations; cycle++) {
    const { blockNumber, quotes } = await readAllPools();
    const ts = new Date().toISOString();

    // Record observations.
    for (const q of quotes) {
      const { base, quote, quotePerBase } = baseAndQuote(q);
      appendFileSync(
        OBS_FILE,
        JSON.stringify({ ts, block: blockNumber.toString(), pool: q.pool, base, quote, priceQuotePerBase: quotePerBase, tick: q.tick, liquidity: q.liquidity }) + "\n",
      );
      (history[q.pool] ??= []).push(quotePerBase);
    }

    // Evaluate each pool (decision logic lives in strategy.ts).
    type Candidate = { pool: string; base: string; quote: string; quotePerBase: number; action: "BUY" | "SELL" | "HOLD"; driftPct: number; score: number; rationale: string; source: "rules" | "nim" };
    const candidates: Candidate[] = [];
    for (const q of quotes) {
      const { base, quote, quotePerBase } = baseAndQuote(q);
      const d = decide(q.pool, base, quote, history[q.pool], BigInt(q.liquidity));
      candidates.push({ pool: q.pool, base, quote, quotePerBase, action: d.action, driftPct: d.driftPct, score: d.score, rationale: d.rationale, source: "rules" });
      if (d.action !== "HOLD") signals++;
    }

    // NIM second opinion on the single most interesting candidate (largest
    // |drift|). On any NIM failure the rule rationale stands (source stays
    // "rules") — the loop never blocks on the LLM.
    const top = [...candidates].sort((a, b) => Math.abs(b.driftPct) - Math.abs(a.driftPct))[0];
    if (top) {
      const nim = await scoreWithNIM({
        pool: top.pool,
        base: top.base,
        quote: top.quote,
        price: top.quotePerBase,
        twap: twap(history[top.pool]),
        driftPct: top.driftPct,
        liquidity: BigInt(quotes.find((q) => q.pool === top.pool)!.liquidity),
        ruleAction: top.action,
        ruleScore: top.score,
      });
      if (nim) {
        top.score = nim.score;
        top.rationale = `[NIM] ${nim.rationale}`;
        top.source = "nim";
      }
    }

    // Execute at most one paper trade: the highest-scored non-HOLD candidate.
    const tradable = candidates.filter((c) => c.action !== "HOLD").sort((a, b) => b.score - a.score);
    let executed: Candidate | null = null;
    if (tradable.length > 0) {
      const c = tradable[0];
      const paperLoss = Math.max(0, paperBaseSpent - paperBaseReceived);
      const lossAfter = c.action === "SELL" ? paperLoss + TRADE_SIZE_BASE : paperLoss;
      if (lossAfter > PAPER_DAILY_LOSS_LIMIT) {
        console.log(`[${ts}] cycle ${cycle}: SKIP ${c.pool} ${c.action} — paper daily loss ${lossAfter.toFixed(4)} would exceed ${PAPER_DAILY_LOSS_LIMIT}`);
      } else if (c.action === "SELL" && (portfolio[c.base] ?? 0) < TRADE_SIZE_BASE) {
        console.log(`[${ts}] cycle ${cycle}: SKIP ${c.pool} SELL — paper ${c.base} balance ${(portfolio[c.base] ?? 0).toFixed(4)} < ${TRADE_SIZE_BASE}`);
      } else if (c.action === "BUY" && (portfolio[c.quote] ?? 0) < TRADE_SIZE_BASE * c.quotePerBase) {
        console.log(`[${ts}] cycle ${cycle}: SKIP ${c.pool} BUY — paper ${c.quote} balance ${(portfolio[c.quote] ?? 0).toFixed(4)} < ${(TRADE_SIZE_BASE * c.quotePerBase).toFixed(4)}`);
      } else {
        if (c.action === "SELL") {
          portfolio[c.base] -= TRADE_SIZE_BASE;
          portfolio[c.quote] = (portfolio[c.quote] ?? 0) + TRADE_SIZE_BASE * c.quotePerBase;
          paperBaseSpent += TRADE_SIZE_BASE;
        } else {
          portfolio[c.quote] -= TRADE_SIZE_BASE * c.quotePerBase;
          portfolio[c.base] = (portfolio[c.base] ?? 0) + TRADE_SIZE_BASE;
          paperBaseReceived += TRADE_SIZE_BASE;
        }
        trades++;
        executed = c;
      }
    }

    // Log every decision.
    for (const c of candidates) {
      const done = executed === c;
      appendFileSync(
        DECISIONS_FILE,
        JSON.stringify({
          ts,
          date: today,
          block: blockNumber.toString(),
          cycle,
          pool: c.pool,
          action: c.action,
          executed: done,
          sizeBase: done ? TRADE_SIZE_BASE : 0,
          priceQuotePerBase: c.quotePerBase,
          driftPct: Number(c.driftPct.toFixed(4)),
          score: Number(c.score.toFixed(1)),
          rationale: c.rationale,
          source: c.source,
          paperPortfolio: done ? portfolio : undefined,
        }) + "\n",
      );
    }

    console.log(
      `[${ts}] cycle ${cycle}/${iterations} block ${blockNumber}: ` +
        candidates.map((c) => `${c.pool} ${c.action} (${c.driftPct.toFixed(2)}%, ${c.score.toFixed(0)})`).join(" | ") +
        (executed ? ` => PAPER TRADE ${executed.action} ${TRADE_SIZE_BASE} ${executed.base} @ ${executed.quotePerBase.toFixed(6)}` : ""),
    );

    if (cycle < iterations) await sleep(intervalSec * 1000);
  }

  savePortfolio(portfolio);

  // Paper P&L: value the portfolio in USDT terms at the latest prices.
  const { quotes } = await readAllPools();
  let paperValueUSDT = 0;
  for (const q of quotes) {
    const { base, quote, quotePerBase } = baseAndQuote(q);
    paperValueUSDT += (portfolio[base] ?? 0) * quotePerBase;
    paperValueUSDT += portfolio[quote] ?? 0;
  }
  const startValue = 0.05 * 0.0603 + 5 + 0.05 * 78.1 + 5 + 0.05 * 0.0621 + 5; // approx, Day-1 prices
  console.log("\n--- loop v1 summary ---");
  console.log(`cycles: ${iterations}, signals (BUY/SELL): ${signals}, paper trades executed: ${trades}`);
  console.log(`paper portfolio: ${JSON.stringify(portfolio)}`);
  console.log(`paper value now: ~${paperValueUSDT.toFixed(4)} USDT (start ~${startValue.toFixed(4)} USDT at Day-1 prices)`);
  console.log(`paper daily loss (conservative, base units): ${Math.max(0, paperBaseSpent - paperBaseReceived).toFixed(4)} / ${PAPER_DAILY_LOSS_LIMIT}`);
  console.log(`logs: ${OBS_FILE}, ${DECISIONS_FILE}, ${PORTFOLIO_FILE}`);
}

main().catch((e) => {
  console.error("loop failed:", e instanceof Error ? e.message : String(e));
  process.exit(1);
});
