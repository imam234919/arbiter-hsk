# Arbiter — Kill-switch / stop-loss demo (Day 4)

HSK Chain Horizon Hackathon · Track 1 · HSK Chain Testnet (chain 133).
Run: Sat 28 Nov 2026. All transactions on the public testnet — verify any
hash at https://testnet-explorer.hsk.xyz/tx/<hash>.

## What was demonstrated

A **scratch** ArbiterVaultV2 — a fresh deploy with the SAME caps as the
production Vault V2 — was driven through every safety path:
pause blocks trades, unpause restores them, the kill-switch is
irreversible and blocks all trades, caps can only be tightened, funds
are locked until kill and are fully recoverable after it.

- Scratch Vault: `0x3b23F4E60DdaC40710d84940d9d4d1994B88174E` (deployed Day 4, deploy tx `0x18638afb447f8189089aa5aa047bdb907e0b1ab7bc4d1b574aed96cbdb060555`)
- Funded minimally: 0.002 WHSK (wrap tx `0xa54b25e0aaa5495eb5429866fc731a68a051b7b3714d0ad9548447f5ff637e33`, transfer tx `0x79ad9f31899b5a9d6d1d11387433ef8d071d0f3b0917c6681c98be9aa6b46b4d`)
- Production Vault V2 `0x7dE07Fc21Ea8E06146B1cd9ce446BceDF6a3bf80` was **never touched** — its balances after the demo are identical to Day 3 (0.01912796 WHSK + 0.06806912 USDT).

## Results

| # | Step | Outcome | Tx | Block | Gas |
|---|------|---------|----|-------|-----|
| 0. Sanity — scratch Vault live, caps = production V2 | PASS | — | — | — |
| 0b. syncHighWaterMark() | PASS | [0x2d2a57c1…](https://testnet-explorer.hsk.xyz/tx/0x2d2a57c17e0c98fb2e3efa14e496beaea654a56e0eb840fbf9435f7b1e587a89) | 36322502 | 28877 |
| 1. setCaps(maxTrade 0.01 -> 0.02) must revert | PASS (revert CapsCanOnlyDecrease) | — | — | — |
| 2. emergencyWithdraw() before kill must revert | PASS (revert NotKilled) | — | — | — |
| 3. pause() then swap must revert PausedVault | PASS | [0x42d66366…](https://testnet-explorer.hsk.xyz/tx/0x42d66366c651fca8da1e332b4cb2aaafc836d6b82e1626e0ee467e5a5059d860) | 36322504 | 44651 |
| 4. unpause() then live swap 0.001 WHSK -> USDT must SUCCEED | PASS | [0x21d14b89…](https://testnet-explorer.hsk.xyz/tx/0x21d14b890a903c333e575b6a872851f94b41e7a5914e9b479b0423df56b39033) | 36322510 | 184486 |
| 5. kill() then swap must revert KilledVault | PASS | [0x5d0ec6cf…](https://testnet-explorer.hsk.xyz/tx/0x5d0ec6cf779baf714eca3cb1e83d18f5053a3d3fd5ab2eaafdf544af74232800) | 36322512 | 44585 |
| 6. emergencyWithdraw() after kill returns ALL funds | PASS | [0xa7b69905…](https://testnet-explorer.hsk.xyz/tx/0xa7b6990569794da1b82d5f542e52914455dee1642813a46103f66f33469c0096) | 36322517 | 37418 |
| 7. Production V2 untouched | PASS | — | — | — |

### 0. Sanity — scratch Vault live, caps = production V2

PASS — WHSK 0.002, USDT 0, HWM 0.002

### 0b. syncHighWaterMark()

PASS — HWM 0.002 WHSK

### 1. setCaps(maxTrade 0.01 -> 0.02) must revert

PASS (revert CapsCanOnlyDecrease) — caps ratchet down only — the agent cannot loosen its own risk limits

### 2. emergencyWithdraw() before kill must revert

PASS (revert NotKilled) — funds are locked in until the kill-switch is pulled

### 3. pause() then swap must revert PausedVault

PASS — paused=true; simulated revert PausedVault; broadcast 0x4f06bac76b4a91d2a4fd17593ef0cf6df3d8fe4dab01216ab5b175d7657452db mined REVERTED (status 0) in block 36322506

### 4. unpause() then live swap 0.001 WHSK -> USDT must SUCCEED

PASS — unpause 0xbaaa815f4134c6fce45ef38be8608e323ee1cccc638c1bdd21747866ae4ee1d9; swap out ~0.078067026207924113 USDT; vault now WHSK 0.001 USDT 0.078067026207924113

### 5. kill() then swap must revert KilledVault

PASS — killed=true (IRREVERSIBLE); simulated revert KilledVault; broadcast 0x4e184eb291eaf7a73b3270acb815936acb9ec14964dc0ea7b161d8119ffdfa53 mined REVERTED (status 0) in block 36322515

### 6. emergencyWithdraw() after kill returns ALL funds

PASS — WHSK 0.001 (0xa7b6990569794da1b82d5f542e52914455dee1642813a46103f66f33469c0096) + USDT 0.078067026207924113 (0xdf5eca2472c478ac47953ba254b7a23bd89ab500b78965603f7c565c89c946eb); Vault balances now 0 / 0

### 7. Production V2 untouched

PASS — V2 still WHSK 0.019127963776743416 / USDT 0.068069125597118455 — identical to Day 3

## Why this matters for the hackathon

- **Pause is the stop-loss brake.** If the agent's strategy goes wrong, the
  owner pauses the Vault and every trade reverts atomically — no partial
  loss is ever taken (verified: a broadcast swap while paused mined
  REVERTED, status 0).
- **Kill is the last resort.** After `kill()`, no trade can ever execute
  again — verified both by simulation and by a broadcast that mined
  reverted. The only remaining function is `emergencyWithdraw()`, which
  returned 100% of the Vault's funds to the owner.
- **Caps ratchet down only.** The agent can tighten its own risk limits at
  any time but can never loosen them — `setCaps` with a larger
  maxTradeSize reverts `CapsCanOnlyDecrease()`.
- **Funds are locked by design.** `emergencyWithdraw()` reverts
  `NotKilled()` before the kill-switch is pulled, so a compromised
  agent cannot drain the Vault without the owner explicitly killing it.

Reproduce: `npm run killswitch-demo -- --vault <scratch-address>`
(deploy a fresh scratch Vault first with `script/DeployScratchVault.s.sol`).
