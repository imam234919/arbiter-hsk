# Arbiter — Day 2 log (Sat 29 Nov 2026)

## 1. Vault contract — DONE, tested, deployed

**Contract:** `contracts/ArbiterVault.sol` (Solidity 0.8.26, Foundry).
The Vault holds the agent's trading funds and is the ONLY path to trade:
every swap goes through `executeTrade()`, which enforces hard caps before
AND after the swap — a trade that would breach a cap reverts atomically,
so no partial loss is ever taken.

Caps (owner = agent wallet `0x1e6738E89dD641b310B3A12dF860EDCD57Ea37cA`,
base token WHSK on testnet):
- `maxTradeSize` 0.01 WHSK — max amountIn of any single trade
- `dailyVolumeLimit` 0.05 — max total amountIn per UTC day
- `dailyLossLimit` 0.02 — max net base-token loss per UTC day
- `maxDrawdown` 0.01 — max drop of the Vault's base balance below its
  all-time high-water mark

Safety: `pause()` / `unpause()`, `kill()` — an IRREVERSIBLE kill-switch
(after kill, no trade can ever run; only `emergencyWithdraw()` returns
funds). Caps ratchet DOWN only — the owner can tighten them but never
loosen them, so the agent cannot talk itself into bigger risk.

**Loss definition (conservative, documented in the contract):** base sold
counts as "lost" until it is bought back — the Vault trusts no price feed,
so a sale is only exonerated when the base returns. A day of fair
round-trip trading ends at zero loss; sustained selling at bad prices
accumulates loss and trips the cap. `dailyLossLimit >= maxTradeSize` by
design, so one max-size sale never breaches the limit on its own. (A
price-based mark-to-market loss was considered and rejected for Day 2:
it needs an on-chain pool-price oracle in the Vault; the conservative
definition is correct for a risk guard and is stated plainly here.)

**Tests:** `forge test` — **13/13 pass** (incl. 2 fuzz tests, 256 runs each):
trade within caps, over-size revert, daily volume cap + next-day reset,
daily loss limit via losing round trips, drawdown block, pause/unpause,
kill + emergency withdraw, only-owner, caps-ratchet-down-only, slippage
guard (`amountOutMinimum`), high-water-mark rise on profit.

**Deployed to HSK testnet (chain 133):**
- Address: `0xD4E9f35abc5355054E135ae80F427AD1Cc0eC5CE`
- Tx: `0xd1447510d63222f6d3bfeffb6f9a96f13642d0cab4afaae0154b7429cf37128e`
- Block 36318852, gas used 957,371 @ 1 gwei = **0.000957 HSK**
- Verified on-chain via `cast`: code present, `owner()` = agent wallet,
  `maxTradeSize()` = 1e16, `baseToken()` = WHSK.
- Deploy script: `script/DeployVault.s.sol` (reads the throwaway key from
  `.keys/agent-testnet-key.json` via env, never committed).

## 2. Faucet correction — drip is 0.1 HSK/24h, not 1 HSK

The parent's handoff said "1 HSK (0x16345785d8a0000 wei)". The actual
faucet tx `0x7abecf41...` has `value = 100000000000000000` = **0.1 HSK**.
Balance after Vault deployment: **0.099043 HSK** (0.1 − 0.000957 deploy
gas — the receipt's blob-gas fields are informational; only the 1-gwei L2
fee was charged). Still ~100 testnet txs of headroom at 1 gwei; the drip
can be claimed again tomorrow (0.1 HSK/24h).

## 3. Agent loop v1 — paper trading, 0 signals on flat pools

**Code:** `src/loop.ts` (poll → TWAP → signal → paper trade),
`src/pools.ts` (shared slot0 reader, extracted from Day-1 `quote.ts`),
`src/strategy.ts` (pure decision logic), `src/strategy.test.ts`.

**Live run:** `npm run loop -- --iterations 12 --interval 15`
(12 cycles × 15 s, blocks 36318908–36319010):
- **Cycles: 12, signals (BUY/SELL): 0, paper trades executed: 0.**
- Every pool, every cycle: HOLD, drift **0.00%** vs the 6-obs TWAP, score
  60/100. Slot0 prices were bit-identical to Day 1 (dHSK/dUSDT 0.060329,
  mWHSK/mUSDT 0.062119, USDT/WHSK 78.1083) — nobody traded these pools
  for 3.5 minutes, and the agent correctly refused to trade without an
  edge. That is the risk discipline working, not a bug.
- Paper portfolio unchanged: `{WHSK: 0.05, USDT: 5, dHSK: 0.05, dUSDT: 5,
  mWHSK: 0.05, mUSDT: 5}` ≈ 18.9115 USDT (start ≈ 18.9111).
- Logs (local only, gitignored): `data/observations.jsonl` (36 rows),
  `data/decisions.jsonl` (36 rows, one rationale per pool per cycle),
  `data/paper-portfolio.json`.

**Decision engine verified separately** (live pools are too flat to
exercise it): `npx tsx src/strategy.test.ts` — **10/10 pass** on
synthetic histories: flat → HOLD; +8.2% vs TWAP → SELL ("trim");
−8.5% → BUY ("accumulate"); +0.3% inside the ±0.5% band → HOLD;
threshold boundary; TWAP windowing; liquidity scoring.

## 4. What remains for Day 3 (Sun 30 Nov)

1. **Testnet SwapRouter02 / QuoterV2 addresses** — still unverified
   anywhere. Without the router address the Vault cannot execute a live
   swap. Check the HSKSwap testnet app / docs / subgraph for the router
   contract; if unpublished, read it from the app's frontend config.
2. **Fund the Vault with test tokens** — it holds 0 test tokens today.
   `mUSDT` is mintable at HashPay's faucet (needs a browser wallet
   connection); `dHSK`/`dUSDT` have no documented faucet. The agent
   wallet holds ~0.099 HSK (gas) but no pool tokens.
3. **Live testnet swaps through the Vault** (small sizes, e.g. 0.001),
   then wire **NVIDIA NIM** for trade rationales (rule-based scoring is
   the fallback that already works).
4. **Dashboard v1** (positions, P&L, trade log) — Day-3/4 work.
5. Faucet re-claim tomorrow if gas runs low (0.1 HSK/24h).

## 5. Risks / notes

- Prize claim still needs mainnet HSK — no free source; ask organizers
  via Telegram re gas support for selected teams.
- A live swap will itself move these thin pools — the first real trades
  create the signal the loop then follows (same as Flowverse's approach).
  The demo must say this plainly.
- Minor display quirk: drift prints as `-0.00%` on some cycles (IEEE
  −0 from a 0.0 float); the value is exactly zero.
