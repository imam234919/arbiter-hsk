# Arbiter — Day 1 log (Fri 28 Nov 2026)

## Done today

1. **Testnet RPC verified** — chain 133, `https://testnet.hsk.xyz`:
   `eth_chainId` = 0x85 (133), block ~36,318,622 and advancing, gas price 1 gwei.
2. **Agent wallet generated** — fresh throwaway keypair, testnet-only, $0 value.
   Address `0x1e6738E89dD641b310B3A12dF860EDCD57Ea37cA`. Private key in
   `.keys/agent-testnet-key.json` (mode 600, gitignored, never committed).
   Balance: **0 HSK**.
3. **Faucet — BLOCKED on captcha (needs a browser/human step).**
   - Official faucet `https://faucet.hskchain.net/faucet` (via `faucet.hsk.xyz` /
     `hsk.xyz/faucet` redirects) requires **Google reCAPTCHA v2**:
     `POST https://faucet-api.hashkeychain.net/api/faucet/drip` with
     `{address, recaptchaToken, HMAC signature}`.
   - Backup thirdweb faucet (0.01 HSK/day) requires **Cloudflare Turnstile**:
     `POST /api/testnet-faucet/claim` with `{chainId, toAddress, turnstileToken}`.
   - The testnet explorer faucet (`testnet-explorer.hsk.xyz/faucet`) is
     unreachable from this VM (TLS opens, HTTP never answers; browser fetch
     also fails). Mainnet explorer responds fine — testnet host only.
   - **No HSK claimed today. Drip once claimed: 0.01 HSK/day (thirdweb figure).**
4. **HSKSwap testnet pools verified live** via the testnet subgraph
   (`graphnode-testnet.hashkeychain.net/subgraphs/name/uniswap-v3/hsk-test`):
   factory `0x1f98431c8ad98523631ae4a59f267346ea31f984` (canonical V3 factory),
   **79 pools**. No WBTC pool exists at all.
   - `dHSK/dUSDT` `0x011b7b61…` fee 3000, TVL ~94,949 dHSK + 1,560 dUSDT, 89 txs
   - `USDT/WHSK` `0xff2b7e50…` fee 500, TVL ~2,832 USDT + 490 WHSK, 135 txs
   - `mWHSK/mUSDT` `0x0bc113fa…` fee 3000, TVL ~88,614 mWHSK + 1,931 mUSDT, 75 txs
   - Testnet QuoterV2 / SwapRouter02 addresses are **not published anywhere
     verifiable** — Day-1 price reads use pool `slot0()` directly.
5. **Test-token faucet found**: HashPay `https://hashpay.tech/faucet` mints free
   mock USDT (mUSDT) for Sepolia + HSK testnet — but needs a browser wallet
   connection (RainbowKit). `dHSK`/`dUSDT` have no documented faucet.
6. **Repo scaffolded + pushed**: https://github.com/imam234919/arbiter-hsk
   - `npm run quote` reads live slot0 prices for the 3 tracked pools + agent
     balance (verified working: dHSK/dUSDT 0.0603, mWHSK/mUSDT 0.0621,
     USDT/WHSK 78.1 USDT per WHSK — toy test-token prices).
   - `npm run typecheck` clean. Commits `1a6ed9b`, `8ea020c` on `main`.

## GO / NO-GO verdict: **CONDITIONAL GO**

The build itself is unblocked: RPC works, pools exist with real liquidity,
the skeleton reads live prices, and the Git link is live. The single blocker
is **0 testnet HSK** — the faucet needs a captcha solved in a browser (or by
hand). Until the claim lands, no contract can be deployed and no swap can be
executed. Next action (parent): run a browser task to claim the official
faucet (or thirdweb) for `0x1e6738E89dD641b310B3A12dF860EDCD57Ea37cA`, then
Day-2 (Vault + loop v1) can proceed. If the faucet stays unclaimed, the
fallback is paper-trade-only development until gas arrives.

## Open risks

- Prize claim needs mainnet HSK — no free source; ask organizers via Telegram.
- QuoterV2/Router testnet addresses still TBD (needed before live swaps).
- `dHSK`/`dUSDT` faucet unknown; HashPay mUSDT needs browser wallet.
- Demo-selection bias toward in-person Seoul pitchers.
