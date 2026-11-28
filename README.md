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
      verifiable yet — Day-1 price reads use the pool's `slot0()` directly.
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
- [ ] Live testnet swaps through Vault + NVIDIA NIM rationale (Sun 30 Nov)
- [ ] Chat UI + stop-loss / kill-switch tests (Mon 1 Dec)
- [ ] Demo video 2–3 min + README polish (Tue 2 Dec)
- [ ] Submit on DoraHacks, target 09:00 WIB (Wed 3 Dec)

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
npm run typecheck
forge test      # Vault unit tests (13 tests, Foundry)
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
