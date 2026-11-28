# Arbiter — risk-capped autonomous trading agent for HSKSwap

Entry to the **HSK Chain Horizon Hackathon** (DoraHacks), **Track 1: AI Agent Trading**.
Deadline: **Thu 3 Dec 2026, 11:00 WIB**. Prize pool 12,000 USDT (3,000 / 2,000 / 1,000 per track).

## What it does

Arbiter polls HSKSwap testnet pools, scores trade candidates (LLM rationale via
NVIDIA NIM, deterministic rules as fallback), and executes swaps through a
**Vault contract** that enforces hard on-chain caps (max per-trade size, daily
loss limit, max drawdown, owner pause / kill-switch). A chat dashboard shows
live positions, P&L, trade log with rationales, and controls for size,
frequency, risk appetite, and assets.

Honest by design: testnet pools are thin and mostly empty — the agent seeds its
own signal and the demo says so plainly. No fake profitability.

## Status — Day 1 (Fri 28 Nov 2026)

- [x] HSK testnet RPC verified: chain 133, `https://testnet.hsk.xyz`, block ~36.2M, gas 1 gwei
- [x] Throwaway testnet-only agent wallet generated (`0x1e6738E89dD641b310B3A12dF860EDCD57Ea37cA`,
      key in `.keys/agent-testnet-key.json`, mode 600, gitignored, $0 value)
- [x] **Faucet claimed 07:00:46 WIB — 0.1 HSK** (drip is 0.1 HSK/24h, not the
      0.01 figure from thirdweb). Tx
      `0x7abecf41cd372f89baa76d60fa4d10973d4ad4d08792ebf0a6c39f9648334c4d`.
      Official faucet needed a reCAPTCHA solved in a browser; the claim was
      completed via a browser task.
- [x] HSKSwap testnet pools verified live via subgraph: **79 pools total**.
      No WBTC pool exists. Best pools: `dHSK/dUSDT` (89 txs),
      `USDT/WHSK` fee 500 (135 txs), `mWHSK/mUSDT` (75 txs).
      Testnet QuoterV2 / SwapRouter02 addresses are not published anywhere
      verifiable — Day-1 price reads use the pool's `slot0()` directly.
      **Day-3 correction: no standard SwapRouter02 exists on this testnet at
      all** (verified on-chain — see "Status — Day 3" below).
- [x] Skeleton: `npm run quote` reads live slot0 prices + agent balance (read-only, $0)

## Status — Day 2 (Sat 29 Nov 2026)

- [x] **ArbiterVault deployed to HSK testnet** (chain 133):
      `0xD4E9f35abc5355054E135ae80F427AD1Cc0eC5CE`,
      tx `0xd1447510d63222f6d3bfeffb6f9a96f13642d0cab4afaae0154b7429cf37128e`
      (block 36318852, gas 957,371 @ 1 gwei ≈ 0.00096 HSK).
      Owner = agent wallet. Base token WHSK. Caps: max trade 0.01, daily
      volume 0.05, daily loss 0.02, max drawdown 0.01 (WHSK).
      **13/13 Foundry tests pass** (`forge test`) — every cap, pause,
      kill-switch, slippage guard, and the caps-ratchet-down-only rule.
      Caps are enforced before AND after each swap (a breaching trade
      reverts atomically). Loss is measured conservatively: base sold counts
      as lost until bought back (the Vault trusts no price feed).
- [x] Agent loop v1: `npm run loop` polls the 3 pools, TWAP/drift signals,
      rule-based scoring with written rationales, paper trades only
      (Router address still unverified — no on-chain execution yet).
      See `DAY2.md` for the run results.
- [x] Live testnet swaps through Vault + NVIDIA NIM rationale — **DONE Day 3, see below**
- [ ] Chat UI + stop-loss / kill-switch tests (Mon 1 Dec)
- [ ] Demo video 2–3 min + README polish (Tue 2 Dec)
- [ ] Submit on DoraHacks, target 09:00 WIB (Wed 3 Dec)

## Status — Day 3 (Sat 28 Nov 2026)

- [x] **Router hunt — CLOSED, with evidence.** There is **no standard
      SwapRouter02 on HSK testnet**. The dominant swap sender
      `0xa6914E66690c6794244B5f66a09eAEbf66254237` (20 of the last 25 swaps)
      has `factory()` → `0x2dC2c21D1049F786C535bF9d45F999dB5474f3A0`
      (the real testnet factory — all 3 tracked pools report it; the
      canonical `0x1f98431c…` factory returns `address(0)` for
      `getPool(USDT,WHSK,500)`, so the Day-1 factory note was wrong) and
      `WETH9()` → WHSK, but its bytecode contains **no**
      `exactInputSingle` / `exactInput` / `exactOutput*` selectors — a
      fork-traced `exactInputSingle` call reverts with ~225 gas and no
      subcalls. It is a combined V2+V3 periphery (`multicall`,
      `swapExactTokensForTokens`, `increaseLiquidity`,
      `uniswapV3SwapCallback`); its V2 functions route through V2 pairs
      that do not exist on this testnet. Real swaps go through a custom
      6,063-byte wrapper `0xcc9a739459283cc0d621068bebf5aaf3dafb1568`
      (`trade(address,uint256,uint256)`). **QuoterV2: not found anywhere
      verifiable** — `slot0()` price reads remain the working fallback.
      `debug_traceTransaction` is not allowed on the testnet RPC.
- [x] **ArbiterVaultV2 deployed to HSK testnet**:
      `0x7dE07Fc21Ea8E06146B1cd9ce446BceDF6a3bf80`,
      tx `0x1e561e8d8e42221c7efb4188ae03fba96443bb1941f36de31380dc041667c6ab`
      (block 36318735). Same caps/accounting/pause/kill/ratchet rules as V1,
      plus `executeDirectSwap` (direct V3 pool swap, no router) and a
      `uniswapV3SwapCallback` that verifies the caller via
      `factory.getPool(token0,token1,fee) == msg.sender` before paying.
      **5/5 Foundry fork tests pass** (`forge test --fork-url
      https://testnet.hsk.xyz --match-contract ArbiterVaultV2ForkTest`) —
      sell 0.001 WHSK → 0.078069 USDT, round-trip buy, fake-pool and
      oversize-trade rejections. V1 unit tests still **13/13**.
- [x] **Vault funding — on-chain only, no browser wallet needed.** Direct
      minting of the mock tokens does NOT work (`mint` reverts "only
      minter" on mUSDT/dUSDT/dHSK/mWHSK; USDT reverts silently). Funded via
      the wrap path: 0.05 HSK → WHSK, 0.02 WHSK → Vault V1
      (tx `0x2623326d…` / `0x9b30593e…`); 0.02 HSK → WHSK, 0.02 WHSK →
      Vault V2 (tx `0x6c6ddcf1…` / `0x8d306d71…`). The HashPay faucet
      (`hashpay.tech/faucet`) needs a browser wallet (RainbowKit) and was
      NOT used — the Vault trades the USDT/WHSK pool and gets USDT by
      swapping WHSK → USDT. Agent balance after funding: ~0.027 HSK +
      0.03 WHSK.
- [x] **Two live testnet swaps through Vault V2 — VERIFIED ON-CHAIN.**
      Sell 0.001 WHSK → **0.078069125597118455 USDT** (tx
      `0x567ef1364ff487a33010b06e1ba87e7b34202c8f4195a03ddfdcafcfc9cc9d11`,
      block 36319536, gas 205,367). Buy back 0.01 USDT →
      **0.000127963776743416 WHSK** (tx
      `0x0aa727913f7fe23429870bc238e20db89804cef6a756e1bc1194ca8174ca3eff`,
      block 36319542, gas 154,766). Both match the fork-test predictions
      exactly. Vault V2 after: 0.01912796 WHSK + 0.06806912 USDT,
      high-water mark 0.01912796, drawdown 0. `npm run swap` (simulate →
      broadcast → verify) does this; `src/swap.ts` calls
      `executeDirectSwap` with a slot0-derived 3%-slippage
      `amountOutMinimum`.
- [x] **NVIDIA NIM wired** (`src/nim.ts`): the loop asks NIM for a
      second-opinion score + rationale on the top candidate each cycle;
      any NIM failure falls back to the rule engine (source tagged
      `"nim"` / `"rules"` in `data/decisions.jsonl`). **Status: NOT
      callable from the build session** — no key in the environment and a
      no-key probe to `integrate.api.nvidia.com` timed out after 20 s;
      the key lives in the parent agent's secure connector flow and must
      be injected as `NVIDIA_NIM_API_KEY`. `npm run nim-test` confirms
      the fallback path.
- [x] **Dashboard v1** (`dashboard/index.html` + `npm run dashboard`):
      static page that reads LIVE on-chain state in the browser (Vault
      balances, high-water mark, drawdown, day volume/loss, slot0 prices,
      `TradeExecuted` events) directly from the public testnet RPC — no
      backend. `dashboard/data.json` (regenerated by `npm run dashboard`)
      supplies context: addresses, caps, the two live swaps, loop history.
      Open `dashboard/index.html` in a browser; it auto-refreshes every 30 s.
- [x] Loop v1 re-run Day 3 (2 cycles): pools still flat (drift 0.00%),
      0 signals — correct HOLD. Paper value ~18.9115 USDT.

## Status — Day 4 (Sat 28 Nov 2026, started a day early)

- [x] **Chat UI / controls — DONE.** The dashboard (`dashboard/index.html`)
      now has a working operator control panel + command log, served by a
      tiny local server (`npm run control`, http://127.0.0.1:8080, Node
      built-ins only, localhost-only). Controls: pause/resume the loop,
      drift threshold (±0.1–5%), trade size, and one-shot Force BUY / SELL /
      HOLD overrides. The loop (`src/loop.ts`) re-reads `data/control.json`
      every cycle; an override applies once, then resets to NONE. **Trade
      size above the on-chain Vault max (0.01 WHSK) is refused with HTTP
      400** — verified live. Free-text operator notes are logged to the
      command log (`data/control-log.jsonl`); the loop reads controls, not
      free text. Verified end-to-end: 2 paused cycles = 0 signals, 0 trades,
      all HOLD with pause rationales; a Force BUY override executed exactly
      one paper trade (0.002 WHSK) and was consumed. `src/control.ts` holds
      the shared types/validation; `src/control-server.ts` the server.
- [x] **Stop-loss / kill-switch demo — DONE, all 7 steps PASS on-chain.**
      Scratch Vault `0x3b23F4E60DdaC40710d84940d9d4d1994B88174E` (fresh
      deploy, same caps as production V2, funded with only 0.002 WHSK;
      deploy tx `0x18638afb…`). Evidence: `docs/KILLSWITCH_DEMO.md`
      (reproduce with `npm run killswitch-demo -- --vault <scratch>`).
      Verified: `setCaps` raise reverts `CapsCanOnlyDecrease()`; `emergencyWithdraw()`
      before kill reverts `NotKilled()`; `pause()` blocks trades (simulated
      `PausedVault` + a broadcast that mined **REVERTED**, tx `0x4f06bac7…`,
      block 36322506); `unpause()` restores trading (live swap 0.001 WHSK →
      0.078067 USDT, tx `0x21d14b89…`, block 36322510); `kill()` is
      irreversible and blocks all trades (simulated `KilledVault` + a
      broadcast mined **REVERTED**, tx `0x4e184eb2…`, block 36322515);
      `emergencyWithdraw()` after kill returned 100% of funds (WHSK
      `0xa7b69905…`, USDT `0xdf5eca24…`); Vault drained to 0/0.
      **Production V2 untouched** — balances identical to Day 3
      (0.01912796 WHSK + 0.06806912 USDT).
- [x] **Demo video script — DONE** (`docs/DEMO_SCRIPT.md`): 2–3 min,
      narration + shot list with exact explorer links and fallback plans.
      Recording still needs a screen recorder + voice (not doable from the
      build session).
- [x] **NVIDIA NIM — still NOT callable from this session** (no key in the
      environment; rule engine stays primary). Not worked around, per the
      Day-4 brief.
- Balances end of Day 4: agent 0.0198 HSK + 0.034 WHSK + 0.078 USDT
      (recovered from the scratch Vault); Vault V2 unchanged; scratch Vault
      killed and drained (0/0). Total spend: $0, testnet only.

## Test-token faucet

- Mock USDT for the `mWHSK/mUSDT` pool: `https://hashpay.tech/faucet`
  ("Mint free mock USDT… Works on Sepolia and HashKey [Chain testnet]") —
  needs a browser wallet connection (RainbowKit).
- `dHSK` / `dUSDT` (the most-traded pool's tokens) have no documented faucet;
  likely minted via the HSKSwap testnet app.

## Run

```bash
npm install
npm run quote   # live slot0 prices for the 3 tracked pools + agent balance
npm run loop -- --iterations 12 --interval 15   # poll, signal, paper-trade
npm run swap -- --in WHSK --out USDT --amount 0.001 --fee 500  # live swap via Vault V2 (simulate -> broadcast -> verify)
npm run fund -- --wrap 0.02 --to-vault 0.02 --vault 0x7dE07Fc21Ea8E06146B1cd9ce446BceDF6a3bf80  # wrap HSK -> WHSK, fund a vault
npm run dashboard  # regenerate dashboard/data.json
npm run nim-test   # check NIM availability / fallback path
npm run typecheck
forge test --match-contract ArbiterVaultTest   # Vault V1 unit tests (13/13, local)
forge test --fork-url https://testnet.hsk.xyz --match-contract ArbiterVaultV2ForkTest  # V2 fork tests (5/5)
```

Foundry: `contracts/ArbiterVault.sol` + `test/ArbiterVault.t.sol`.
Deploy (testnet only, needs the throwaway key in `.keys/`):
```bash
PRIVATE_KEY=$(python3 -c "import json;print(json.load(open('.keys/agent-testnet-key.json'))['privateKey'])") \
  forge script script/DeployVault.s.sol --rpc-url https://testnet.hsk.xyz --broadcast
```

Requires Node 20+. No secrets in the repo: the agent key stays in `.keys/`
(gitignored) and is testnet-only.

## Risks (from the research report)

1. **Prize claim needs mainnet HSK** — no free source exists; must be bought
   (exchange + KYC + money). Ask organizers in Telegram whether selected
   teams get gas support.
2. Faucet drip is **0.1 HSK/24h** (verified: claim tx above). Agent balance
   after Vault deployment: **~0.099 HSK** — enough for ~100 testnet txs at
   1 gwei; claim again tomorrow if more is needed.
3. Empty testnet pools — agent creates its own signal; never fake profits.
4. Demo-selection bias toward in-person Seoul pitchers.
5. KYC / payout details unstated on the DoraHacks page.

## Links

- Hackathon: https://dorahacks.io/hackathon/hskchainseoul/detail
- Docs: https://docs.hskchain.net/
- HSKSwap: https://app.hskswap.com/
- Testnet subgraph: https://graphnode-testnet.hashkeychain.net/subgraphs/name/uniswap-v3/hsk-test
- Research report: `../hsk-hackathon-research-2026-11-28.md`
