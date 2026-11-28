# Arbiter — Day 3 log (Sat 28 Nov 2026)

Track 1: AI Agent Trading. Deadline Thu 3 Dec 2026 11:00 WIB.
Repo: https://github.com/imam234919/arbiter-hsk (main)

## Verdict: GO — live swaps work end to end

Day 3 closed the two open Day-2 blockers: (1) there is **no standard
SwapRouter02 on HSK testnet** — and the Vault no longer needs one, it swaps
directly against the pool; (2) the Vault is funded and has executed **two
live, verified on-chain swaps** through the caps. NIM is wired with a
rule-based fallback but is **not callable from this session** (no key). The
dashboard v1 is live-reading on-chain state.

## 1. Router hunt — no standard SwapRouter02 exists (verified on-chain)

Evidence, all read live from the testnet:

- The dominant swap sender in the testnet subgraph (20 of the last 25 swaps)
  is `0xa6914E66690c6794244B5f66a09eAEbf66254237`. Its `factory()` returns
  `0x2dC2c21D1049F786C535bF9d45F999dB5474f3A0` and `WETH9()` returns WHSK
  `0xCA8aAceEC5Db1e91B9Ed3a344bA026c4a2B3ebF6`. 24,497 bytes of code.
- All 3 tracked pools report `0x2dC2c21D…` as their factory, and
  `getPool(USDT, WHSK, 500)` on it returns the tracked pool
  `0xff2b7e50…`. The canonical factory `0x1f98431c…` returns `address(0)`
  for the same call — **the Day-1 "canonical factory" claim was wrong**;
  `src/config.ts` is corrected.
- `0xa691…` bytecode contains **no** `exactInputSingle` (`0x414bf389`),
  `exactInput`, `exactOutputSingle`, or `exactOutput` selectors. A
  fork-traced `exactInputSingle` call reverts with ~225 gas and no subcalls
  (the Vault caught it as `SwapFailed()`, selector `0x81ceff30`).
- It IS a combined V2+V3 periphery: dispatcher contains `multicall`
  (`0xac9650d8`), `swapExactTokensForTokens` (`0x472b43f3`),
  `swapTokensForExactTokens` (`0x42712a67`), `increaseLiquidity`
  (`0x219f5d17`), `uniswapV3SwapCallback` (`0xfa461e33`), `selfPermit`,
  `sweepTokenWithFee`, `checkOracleSlippage`, `pull`,
  `unwrapWETH9WithFee`.
- A fork test of `swapExactTokensForTokens` FAILED: it pulls WHSK to a
  computed V2 pair address `0x08CBFAC5c189BA70C20Ae5105265666329983E91` that
  has no code ("call to non-contract address") — its V2 functions route
  through V2 pairs that do not exist on this testnet.
- Real swaps go through a custom 6,063-byte wrapper
  `0xcc9a739459283cc0d621068bebf5aaf3dafb1568` whose only function is
  `trade(address,uint256,uint256)` (selector `0xb44b96e1`, confirmed via
  `cast 4byte`); a real swap tx
  `0x0e48fbebebc97e83b3c94be282355a14c6b9daddd992246f9d83b84f9e4990f0`
  went to that wrapper, and the pool Swap log's sender was `0xa691…`
  with recipient `0xcc9a…` (verified from the tx receipt).
- `debug_traceTransaction` is NOT allowed on the testnet RPC (error -32601).
- **QuoterV2: not found anywhere verifiable** — slot0 price reads are the
  working fallback.

Conclusion: do not assume a standard router on this testnet. The Vault
talks to the pool directly (see §3).

## 2. Vault funding — on-chain only, no browser wallet needed

Probed with eth_call `mint(address,uint256)` from the agent key:

| Token | Result |
|---|---|
| mUSDT `0xeb21a034…` | reverts "only minter" |
| dUSDT `0xf2329f53…` | reverts "only minter" |
| dHSK `0xdf8652fb…` | reverts "only minter" |
| mWHSK `0x3e56df9b…` | reverts "only minter" |
| USDT `0x98B6173A…` | reverts, no message |
| `owner()` on all probed tokens | reverts |

Direct minting does not work. Funded via the wrap path instead:

- **Vault V1** (`0xD4E9f35a…`): wrapped 0.05 HSK → WHSK
  (tx `0x2623326d45a9683bdae4c214ff3d24d03005e9f4cd3a23d6d60e406b4e20da84`),
  transferred 0.02 WHSK → V1
  (tx `0x9b30593ec43f779f5216dec2ac4956d19150077068a4630f2b52330bcd1829e6`).
- **Vault V2** (`0x7dE07Fc2…`): wrapped 0.02 HSK → WHSK
  (tx `0x6c6ddcf130515fa65af70f6e85d8673b5655c0f642119ba0d1ce9140e96c6297`),
  transferred 0.02 WHSK → V2
  (tx `0x8d306d71973810509cace60e5db945884b509d9820c8d0c6b88d98f93624e531`).

The HashPay faucet (`https://hashpay.tech/faucet`) returns only
"Redirecting…" (15 bytes) from this VM and needs a browser wallet
(RainbowKit) — NOT used, and not needed: the Vault trades the USDT/WHSK
pool and obtains USDT by swapping WHSK → USDT. If a browser step is ever
wanted for mUSDT: open hashpay.tech/faucet in a browser, connect a wallet
(RainbowKit), mint mUSDT to the agent address — do NOT import the agent
key into any browser wallet.

Agent balance after funding: ~0.0273 HSK + 0.03 WHSK. Faucet drip is
0.1 HSK / 24h (re-claim available ~07:00 WIB Sun 29 Nov).

## 3. ArbiterVaultV2 — direct pool swaps

`contracts/ArbiterVaultV2.sol` — same caps/accounting/pause/kill/ratchet
rules as V1, plus `executeDirectSwap(pool, zeroForOne, amountSpecified,
sqrtPriceLimitX96, amountOutMinimum)` and `uniswapV3SwapCallback`
(verifies caller via `factory.getPool(token0,token1,fee) == msg.sender`
before paying). Shared internals `_checkPreTrade` / `_settleTrade` /
`_doPoolSwap` (refactored to fix a "stack too deep" compile error).
HSKSwap factory constant `0x2dC2c21D1049F786C535bF9d45F999dB5474f3A0`.
TickMath bounds inlined (MIN+1 = 4295128740, MAX-1 =
1461446703485210103287273058052440963972); sqrtPriceLimitX96 = 0 means
no limit. Deploy script `script/DeployVaultV2.s.sol`.

- Deployed: `0x7dE07Fc21Ea8E06146B1cd9ce446BceDF6a3bf80`
  (tx `0x1e561e8d8e42221c7efb4188ae03fba96443bb1941f36de31380dc041667c6ab`,
  block 36318735). Caps identical to V1: maxTradeSize 0.01,
  dailyVolumeLimit 0.05, dailyLossLimit 0.02, maxDrawdown 0.01 (WHSK).
  Base token WHSK `0xCA8aAceEC5Db1e91B9Ed3a344bA026c4a2B3ebF6`. Owner =
  agent wallet.
- Tests: `test/ArbiterVaultV2.t.sol` — **5/5 pass on the fork**
  (`forge test --fork-url https://testnet.hsk.xyz
  --match-contract ArbiterVaultV2ForkTest`): sell 0.001 WHSK →
  0.078069125597118455 USDT (matches slot0 quote); round-trip buy 0.01
  USDT → 0.000127963776743416 WHSK; rejects fake pool (EOA, bare revert),
  rejects non-pool contract with `InvalidPool` (MockPool in the test
  file), rejects oversize trade. V1 unit tests still **13/13** locally.
  Note: the V2 fork tests REQUIRE `--fork-url`; a plain `forge test`
  shows 1 failure (setUp reverts on an empty local chain) — expected,
  not a regression; noted in the test file header.
- `src/swap.ts` rewritten for direct swaps: calls `executeDirectSwap`
  on pool `0xff2b7E501C870980Bf5641B4a70D0F9fb0f6f6ab`
  (zeroForOne=false for WHSK→USDT), reads live slot0, computes a
  3%-slippage `amountOutMinimum`, SIMULATES first (eth_call), then
  broadcasts, then verifies Vault balances + highWaterMark/drawdown.
  `npm run swap -- --in WHSK --out USDT --amount 0.001 --fee 500`.

## 4. Live swaps — verified on-chain

| # | Direction | In | Out | Tx | Block | Gas |
|---|---|---|---|---|---|---|
| 1 | WHSK → USDT | 0.001 WHSK | 0.078069125597118455 USDT | `0x567ef1364ff487a33010b06e1ba87e7b34202c8f4195a03ddfdcafcfc9cc9d11` | 36319536 | 205,367 |
| 2 | USDT → WHSK | 0.01 USDT | 0.000127963776743416 WHSK | `0x0aa727913f7fe23429870bc238e20db89804cef6a756e1bc1194ca8174ca3eff` | 36319542 | 154,766 |

Both match the fork-test predictions exactly. Vault V2 after:
WHSK 0.019127963776743416, USDT 0.068069125597118455, highWaterMark
0.019127963776743416, drawdown 0. Pool price stable at 78.1083 USDT/WHSK
(tick -43584) through both swaps. `TradeExecuted` events for both are
queryable on-chain (topic
`0x6d2a49dc58cbd626bd59e1de8c53b7f89e2d4593ffa0c77aaadb93d227fb077a`).

## 5. NVIDIA NIM — wired, NOT callable from this session

`src/nim.ts`: `scoreWithNIM()` POSTs to
`https://integrate.api.nvidia.com/v1/chat/completions` (model
`meta/llama-3.1-8b-instruct`, strict JSON, 15 s timeout, key from
`NVIDIA_NIM_API_KEY` env only — never logged, never stored). Any failure
(no key, timeout, non-2xx, bad JSON) returns null and the loop keeps the
rule rationale. `src/loop.ts` now asks NIM for a second opinion on the
top candidate each cycle and tags decisions `"nim"` / `"rules"` in
`data/decisions.jsonl`. `npm run nim-test` verifies the path.

Status: **NOT callable from the build session.** `NVIDIA_NIM_API_KEY`
and `NVIDIA_API_KEY` are both unset here; a no-key probe to the endpoint
timed out after 20 s (HTTP 000); no connector doc or CLI exists on disk
(`~/workspace/custom-connectors/` is empty; `muse.connector_search`
for "nvidia NIM" returned no match). The key lives in the parent
agent's secure connector flow (entered 2026-11-24, value never stored)
— it must be injected as `NVIDIA_NIM_API_KEY` for live LLM rationales.
The rule-based engine stays primary until then.

## 6. Dashboard v1

`dashboard/index.html` + `src/dashboard.ts` (`npm run dashboard`
regenerates `dashboard/data.json`).

- The page reads **live** on-chain state in the browser via plain fetch
  JSON-RPC to the public testnet RPC — no backend: Vault V1/V2 balances
  (WHSK, USDT), high-water mark, drawdown, day volume/loss
  (`dayStats`), slot0 prices for the 3 pools, and `TradeExecuted`
  events (verified: the page's exact `eth_getLogs` query returns the
  2 live events). Auto-refresh every 30 s.
- `dashboard/data.json` supplies context: addresses, caps, the two live
  swaps, funding txs, loop history (observations/decisions/paper
  portfolio), NIM status.
- P&L shown honestly: Vault V2 value in WHSK vs the 0.02 WHSK funded
  (currently slightly negative from fees/slippage — the round trip is a
  demo, not a profit).

## 7. Loop re-run (Day 3)

`npm run loop -- --iterations 2 --interval 10`: 2 cycles, all 3 pools
HOLD (drift 0.00%), 0 signals, 0 paper trades. Paper value ~18.9115
USDT (start ~18.9111). Correct HOLD — pools are flat.

## 8. What remains (Day 4, Sun 29 Nov)

1. **Demo video (2–3 min)** — the biggest remaining deliverable: screen
   record the dashboard + a live swap + the loop, narrate the router
   finding and the caps. Needs a screen recorder + voice; the build
   session cannot do this alone — parent/Imam step or a browser task.
2. **Chat UI / controls** — the brief asks for a chat dashboard with
   controls (size, frequency, risk appetite, assets). Dashboard v1 is
   read-only; a minimal control panel (read-only display of caps +
   links to the loop/swap commands) is the cheap version; a real
   interactive control plane is a Day-4 stretch goal.
3. **Stop-loss / kill-switch demo** — exercise `pause()` and `kill()`
   on a scratch Vault (NOT the funded V2) and record the reverts.
4. **NIM live call** — needs the parent to inject `NVIDIA_NIM_API_KEY`
   into the run environment, then `npm run nim-test` + one loop cycle
   to capture a real `[NIM]` rationale in the decisions log.
5. **Faucet re-claim** (~07:00 WIB Sun 29 Nov, 0.1 HSK/24h) if more gas
   is needed — browser task, captcha.
6. **Submit prep** — DoraHacks account + submission form (testnet only
   for the submit itself). Target: submit Wed 3 Dec 09:00 WIB.
   **CRITICAL RISK (unchanged): prize claim needs a mainnet HSK deploy
   and there is no free source of mainnet HSK** — must be bought
   (exchange + KYC + money); ask organizers via Telegram re gas support
   for selected teams.

## Files changed Day 3

- `contracts/ArbiterVaultV2.sol` (new), `script/DeployVaultV2.s.sol` (new),
  `test/ArbiterVaultV2.t.sol` (new), `broadcast/DeployVaultV2.s.sol/133/run-latest.json`
- `src/swap.ts` (rewritten: direct swaps), `src/fund.ts` (--vault flag),
  `src/nim.ts` (new), `src/nim-test.ts` (new), `src/loop.ts` (NIM wiring,
  `source` field), `src/config.ts` (real factory/periphery/wrapper),
  `src/dashboard.ts` (new), `package.json` (swap/fund/dashboard/nim-test scripts)
- `dashboard/index.html` (new), `dashboard/data.json` (generated)
- `README.md` (Day-3 status), `DAY3.md` (this file)
- `data/` — loop logs grew by 2 cycles (observations/decisions)

## Balances (end of Day 3, on-chain)

- Agent `0x1e6738E89dD641b310B3A12dF860EDCD57Ea37cA`: ~0.0273 HSK + 0.03 WHSK
- Vault V1 `0xD4E9f35a…`: 0.02 WHSK (funded, no live swaps)
- Vault V2 `0x7dE07Fc2…`: 0.01912796 WHSK + 0.06806912 USDT
- Gas used Day 3: ~0.00096 HSK (V2 deploy) + swaps ~360k gas ≈ 0.00036 HSK
  + funding wraps/transfers ≈ 0.0002 HSK. Total spend: $0.
