# Arbiter — Day 4 log (Sat 28 Nov 2026, started a day early)

Track 1: AI Agent Trading. Deadline Thu 3 Dec 2026 11:00 WIB.
Repo: https://github.com/imam234919/arbiter-hsk (main)

## Verdict: GO — controls work, kill-switch proven on-chain

Day 4 closed the remaining build items except the video recording itself:
(1) the dashboard is now a working control plane — pause, drift threshold,
trade size, one-shot overrides, operator command log — with the on-chain
Vault caps as a hard ceiling; (2) the kill-switch was demonstrated end to
end on a scratch Vault with the same caps: pause blocks trades, unpause
restores them, kill is irreversible and blocks everything, emergency
withdraw returns 100% of funds; (3) the 2–3 min demo video script is
written and ready to record. NIM remains uncallable from this session (no
key) — not worked around, per the brief. The funded production Vault V2
was never touched.

## 1. Chat UI / controls — done and verified live

Design (deliberately boring and reliable): the operator writes
`data/control.json`; the loop re-reads it at the start of **every** cycle.
No sockets, no daemon to babysit between loop runs. The dashboard talks to
the file through a tiny local HTTP server (`src/control-server.ts`, Node
built-ins only, binds 127.0.0.1 only).

Files:
- `src/control.ts` — shared types, defaults, validation. Hard limits mirror
  the on-chain Vault V2 caps. `validateControlPatch()` REJECTS out-of-range
  values at the API boundary (HTTP 400); `clampControl()` is the loop's
  defense-in-depth clamp.
- `src/control-server.ts` — serves `dashboard/` + the API:
  `GET /api/control`, `POST /api/control` (validated), `GET /api/control-log`,
  `POST /api/note` (operator note, logged only — the loop reads controls,
  not free text). Every control change is appended to
  `data/control-log.jsonl`.
- `src/loop.ts` — per cycle: loads control, clamps trade size to
  `min(size, 0.01)` (Vault maxTradeSize), passes `driftThresholdPct` into
  `decide()`, pauses (all HOLD with a pause rationale, NIM skipped),
  applies a one-shot override (BUY/SELL forces the top candidate;
  HOLD forces no trade), then **consumes** the override (resets to NONE,
  logged). Decisions in `data/decisions.jsonl` now carry a `control` field.
- `src/strategy.ts` — `decide()` accepts an optional
  `{ driftThresholdPct }`; defaults unchanged, so existing tests pass.
- `dashboard/index.html` — two new cards (10 total): **Control panel**
  (pause/resume, threshold, trade size, Force BUY/SELL/HOLD once, Clear)
  and **Operator chat / command log**. When opened as a static file (no
  control server) the panel degrades gracefully to a "control server not
  running" banner — the live on-chain cards still work. The panel states
  plainly that controls steer the loop only and never touch the Vault.
- `package.json` — `npm run control` (port 8080, `--port` flag available).

Verification (live, this session):
- `POST /api/control {"tradeSizeBase": 0.05}` → **HTTP 400**:
  "tradeSizeBase 0.05 exceeds the on-chain Vault maxTradeSize 0.01 WHSK —
  refused".
- Loop, 2 cycles, `paused=true` → 0 signals, 0 trades; every decision HOLD
  with rationale "operator PAUSE — loop holding, no trades this cycle."
  (blocks 36322362).
- Loop, 2 cycles, `override=BUY, tradeSize=0.002, paused=false` → cycle 1
  forced BUY executed exactly one paper trade (0.002 WHSK; portfolio WHSK
  0.05 → 0.052, USDT 5 → 4.8438); override auto-consumed (file back to
  NONE); cycle 2 normal HOLD. Paper value unchanged (~18.9114 USDT).
- Dashboard served via the control server contains the new cards; its JS
  passes `node --check`. Control file reset to defaults at the end
  (paused=false, ±0.5%, 0.001, NONE).

## 2. Stop-loss / kill-switch demo — all 7 steps PASS on-chain

Scratch Vault `0x3b23F4E60DdaC40710d84940d9d4d1994B88174E` — fresh deploy
(`script/DeployScratchVault.s.sol`, deploy tx
`0x18638afb447f8189089aa5aa047bdb907e0b1ab7bc4d1b574aed96cbdb060555`),
same caps as production V2 (maxTrade 0.01 / dailyVol 0.05 / dailyLoss
0.02 / maxDd 0.01 WHSK), funded minimally with 0.002 WHSK (wrap tx
`0xa54b25e0aaa5495eb5429866fc731a68a051b7b3714d0ad9548447f5ff637e33`,
transfer tx `0x79ad9f31899b5a9d6d1d11387433ef8d071d0f3b0917c6681c98be9aa6b46b4d`).
Full evidence: `docs/KILLSWITCH_DEMO.md`. Runner: `src/killswitch-demo.ts`
(`npm run killswitch-demo -- --vault 0x...`); it REFUSES to run against the
production V2 address.

| # | Step | Result | Tx / block |
|---|------|--------|-----------|
| 0 | Sanity: live, caps = V2, WHSK 0.002, HWM synced to 0.002 | PASS | sync `0x2d2a57c1…` / 36322502 |
| 1 | setCaps raise (0.01 → 0.02) must revert | PASS — `CapsCanOnlyDecrease()` | simulated |
| 2 | emergencyWithdraw before kill must revert | PASS — `NotKilled()` | simulated |
| 3 | pause() then swap must revert | PASS — `PausedVault()`; broadcast mined **REVERTED** | pause `0x42d66366…` / 36322504; revert `0x4f06bac7…` / 36322506, status 0 |
| 4 | unpause() then live swap 0.001 WHSK → USDT | PASS — out 0.078067 USDT | swap `0x21d14b89…` / 36322510, gas 184,486 |
| 5 | kill() then swap must revert | PASS — `KilledVault()`; broadcast mined **REVERTED** | kill `0x5d0ec6cf…` / 36322512; revert `0x4e184eb2…` / 36322515, status 0 |
| 6 | emergencyWithdraw WHSK + USDT after kill | PASS — 100% returned, Vault 0/0 | WHSK `0xa7b69905…` / 36322517; USDT `0xdf5eca24…` / 36322519 |
| 7 | Production V2 untouched | PASS — 0.01912796 WHSK + 0.06806912 USDT, identical to Day 3 | — |

Notes:
- The two "broadcast reverted" txs used an explicit gas limit so viem
  skipped gas estimation (estimation would have thrown before broadcast) —
  that is how a revert becomes real on-chain evidence instead of a
  simulation.
- Drawdown after the step-4 swap was 0.001 WHSK (HWM 0.002, base balance
  0.001 after selling) — correct under the Vault's conservative loss
  definition (base sold counts as lost until bought back), and well under
  the 0.01 max drawdown.
- Two bugs found while building the demo script and fixed: (1) the script
  never called `main()` (silent exit 0, zero output); (2) the VAULT_ABI
  lacked the custom error definitions, so viem could not decode revert
  reasons (`0xd5fc7ebb` = `CapsCanOnlyDecrease()`). Both fixed; the final
  run passed all 7 steps in one go.

## 3. Demo video script — done

`docs/DEMO_SCRIPT.md`: 2–3 min, narration + shot list with exact explorer
links, recording checklist (control server up, loop ready, tabs pre-loaded),
and fallback plans (flat pools → narrate HOLD discipline; slow explorer →
show hashes from the docs). **Recording itself is NOT done** — it needs a
screen recorder + voice, which this session cannot do.

## 4. NVIDIA NIM — still not callable (by design, not worked around)

No key in the environment, no connector doc/CLI on disk (same as Day 3).
The rule engine stays primary; every decision is logged with a written
rationale. No time was spent working around this, per the Day-4 brief.

## 5. Tests

- `npm run typecheck` — clean.
- `npx tsx src/strategy.test.ts` — **10/10 pass** (decide() threshold
  override covered by the existing suite's default path; the override
  param defaults to the constant).
- `forge test --match-contract ArbiterVaultTest` — **13/13 pass** (V1, local).
- `forge test --fork-url https://testnet.hsk.xyz --match-contract ArbiterVaultV2ForkTest` — **5/5 pass** (V2, fork).
- `forge build` — clean (one pre-existing lint hint, not an error).
- Control plane + loop: verified live (see §1). Kill-switch: verified
  on-chain (see §2).

## 6. Balances (end of Day 4, on-chain, block 36322550)

- Agent `0x1e6738E89dD641b310B3A12dF860EDCD57Ea37cA`: **0.0198 HSK +
  0.034 WHSK + 0.078067 USDT** (USDT + 0.001 WHSK recovered from the
  scratch Vault via emergencyWithdraw).
- Vault V2 `0x7dE07Fc2…`: 0.01912796 WHSK + 0.06806912 USDT — unchanged.
- Vault V1 `0xD4E9f35a…`: 0.02 WHSK (funded, no live swaps).
- Scratch Vault `0x3b23F4E6…`: **killed, WHSK 0 / USDT 0**.
- Day-4 gas: deploy ~0.001 HSK + wrap 0.005 HSK (converted, not spent) +
  demo txs ~0.001 HSK. Faucet re-claim (0.1 HSK/24h) available ~07:00 WIB
  Sun 29 Nov if more gas is needed. Total spend: $0.

## 7. Files changed Day 4

- `src/control.ts` (new), `src/control-server.ts` (new),
  `src/killswitch-demo.ts` (new), `script/DeployScratchVault.s.sol` (new)
- `src/loop.ts` (control plane), `src/strategy.ts` (threshold option),
  `dashboard/index.html` (control panel + command log cards),
  `package.json` (`control`, `killswitch-demo` scripts),
  `dashboard/data.json` (regenerated), `README.md` (Day-4 status)
- `docs/KILLSWITCH_DEMO.md` (new), `docs/DEMO_SCRIPT.md` (new), `DAY4.md` (this file)
- `broadcast/DeployScratchVault.s.sol/133/run-latest.json` (deploy record)
- `data/` (control file, command log, loop logs — gitignored, local only)

## 8. What remains (Day 5, Tue 2 Dec + submit Wed 3 Dec)

1. **Demo video recording (2–3 min)** — biggest remaining item; needs a
   screen recorder + voice. Script is ready (`docs/DEMO_SCRIPT.md`).
2. Faucet re-claim ~07:00 WIB Sun 29 Nov if more gas is needed (browser
   task, captcha) — agent still holds ~0.02 HSK, so likely unnecessary.
3. Submit prep — DoraHacks account + form; target Wed 3 Dec 09:00 WIB
   (hard deadline 11:00 WIB). Submission needs testnet only.
4. **Unchanged critical risk: prize claim needs a mainnet HSK deploy and
   there is no free source of mainnet HSK** — must be bought (exchange +
   KYC + money); ask organizers via Telegram re gas support for selected
   teams.
