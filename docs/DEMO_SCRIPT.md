# Arbiter — Demo video script (2–3 minutes)

HSK Chain Horizon Hackathon · Track 1: AI Agent Trading.
Target length: **2 min 30 s – 3 min**. Format: screen recording + voiceover
(OBS Studio, 1920×1080, capture the dashboard + terminal + explorer).
No face cam needed. Honest framing throughout: this is a **testnet** demo,
pools are thin, the agent seeds its own signal — say so on camera.

## Recording checklist (do before pressing record)

- [ ] Terminal 1: `cd ~/workspace/hsk-arbiter && npm run control` — dashboard
      live at http://127.0.0.1:8080 (control panel enabled).
- [ ] Terminal 2: ready to run `npm run loop -- --iterations 4 --interval 10`.
- [ ] Browser tabs open: dashboard (localhost:8080), testnet explorer
      https://testnet-explorer.hsk.xyz, repo https://github.com/imam234919/arbiter-hsk.
- [ ] Explorer tabs pre-loaded (paste the hashes):
      - Live swap 1 (Day 3): https://testnet-explorer.hsk.xyz/tx/0x567ef1364ff487a33010b06e1ba87e7b34202c8f4195a03ddfdcafcfc9cc9d11
      - Live swap 2 (Day 3): https://testnet-explorer.hsk.xyz/tx/0x0aa727913f7fe23429870bc238e20db89804cef6a756e1bc1194ca8174ca3eff
      - Kill-switch paused revert (Day 4): https://testnet-explorer.hsk.xyz/tx/0x4f06bac76b4a91d2a4fd17593ef0cf6df3d8fe4dab01216ab5b175d7657452db
      - Kill-switch killed revert (Day 4): https://testnet-explorer.hsk.xyz/tx/0x4e184eb291eaf7a73b3270acb815936acb9ec14964dc0ea7b161d8119ffdfa53
- [ ] Kill-switch evidence open: `docs/KILLSWITCH_DEMO.md` in the repo.
- [ ] Kill the control server's test state first: control file at defaults
      (paused=false, threshold ±0.5%, size 0.001, override NONE).

## Script (narration + shots)

### 0:00–0:15 — Hook
**On screen:** dashboard, Vault V2 card (live balances).
**Say:** "Autonomous trading agents are powerful — and dangerous when they
trade without guardrails. Arbiter is an AI trading agent for HSKSwap where
every trade is capped on-chain: maximum trade size, daily volume, daily
loss, and maximum drawdown, enforced by a smart contract, not by a promise."

### 0:15–0:45 — What it is (dashboard tour)
**On screen:** scroll the dashboard — Vault V2 balances + high-water mark,
pools with live slot0 prices, caps card, trade log.
**Say:** "This is the live dashboard, reading directly from HSK Chain
testnet. The Vault holds the funds. The pools are HSKSwap testnet pools —
WHSK/USDT, dHSK/dUSDT, mWHSK/mUSDT. The loop polls prices, computes a TWAP,
and only trades when the price drifts outside its band. Most of the time it
correctly holds — testnet pools are thin, and discipline is the feature."

### 0:45–1:20 — A real trade, on-chain
**On screen:** terminal — run `npm run loop -- --iterations 4 --interval 10`
(or show the recorded Day-3 output); then switch to the explorer and open
live swap 1.
**Say:** "When there is an edge, the agent trades through the Vault. Here is
a real swap from Day 3: 0.001 WHSK for 0.078 USDT, mined in block 36319536 —
and the reverse trade, 0.01 USDT back to WHSK. Both went through the Vault's
caps: neither trade could exceed 0.01 WHSK, and the daily loss limit is
0.02. The Vault's callback verifies the pool is a genuine HSKSwap pool
before it pays — a fake pool is rejected on-chain."

### 1:20–2:00 — Safety demo (the part judges remember)
**On screen:** `docs/KILLSWITCH_DEMO.md` results table, then the explorer —
open the paused-revert tx (status: reverted), then the killed-revert tx.
**Say:** "The safety story is the point. On a scratch Vault with the same
caps, we proved every guard. Pause the Vault and a trade reverts — this
transaction was broadcast while paused and mined reverted. Unpause, and a
real swap goes through. Pull the kill-switch and no trade can ever run
again — another broadcast, mined reverted. The only thing left is emergency
withdraw, which returned one hundred percent of the funds to the owner. And
the caps ratchet down only: the agent can tighten its own limits, but it can
never loosen them."

### 2:00–2:30 — Chat UI / controls
**On screen:** dashboard control panel — click Pause, show the status badge
flip to PAUSED; set drift threshold to 1.5%; fire a one-shot Force BUY;
show the command log entry appear.
**Say:** "The operator stays in control. From the dashboard you can pause
the loop, change the drift threshold, adjust trade size — never above the
Vault's on-chain maximum of 0.01 — or force a single buy, sell, or hold.
Every command is logged in the operator chat, and the loop picks it up on
its next cycle. The controls steer the loop; the Vault's caps are the final
word, and they live on-chain."

### 2:30–2:50 — Honest caveats
**On screen:** dashboard footer / README risk section.
**Say:** "Two honest notes. One: this is testnet. HSKSwap's testnet has no
standard router — we verified that on-chain and swap directly against the
pools — and the pools are thin, so the agent seeds its own signal with tiny
trades. Two: the LLM rationale layer is wired for NVIDIA NIM, but the key
isn't reachable from the build environment, so the rule engine is primary
and every decision is still logged with a written rationale. And winning
teams must deploy on mainnet — there is no free source of mainnet HSK, which
we've flagged to the organizers."

### 2:50–3:00 — Close
**On screen:** repo page https://github.com/imam234919/arbiter-hsk.
**Say:** "Arbiter: an autonomous trading agent that cannot hurt itself —
caps on-chain, a pause button, and a kill-switch that works. Code, demo
evidence, and the kill-switch log are all in the repo. Thank you."

## Shot list (for the editor)

| # | Shot | Source | Length |
|---|------|--------|--------|
| 1 | Dashboard Vault V2 + pools | localhost:8080 | 0:00–0:45 |
| 2 | Terminal loop run (4 cycles) | `npm run loop -- --iterations 4 --interval 10` | 0:45–1:05 |
| 3 | Explorer: Day-3 swap txs | links above | 1:05–1:20 |
| 4 | KILLSWITCH_DEMO.md + reverted txs | repo + explorer links above | 1:20–2:00 |
| 5 | Control panel: pause, threshold, Force BUY, command log | localhost:8080 | 2:00–2:30 |
| 6 | README risk section / repo page | github.com/imam234919/arbiter-hsk | 2:30–3:00 |

## If something goes wrong while recording

- Loop shows all HOLD: that's normal on flat pools — narrate it as
  discipline ("no edge, no trade"), then cut to the recorded Day-3 swaps.
- Control server not running: the dashboard shows a "control server not
  running" banner — restart with `npm run control` and re-record that shot.
- Explorer slow: the testnet explorer is often unreachable from some
  networks; fall back to showing the tx hashes from `docs/KILLSWITCH_DEMO.md`
  and `DAY3.md` on screen instead of the live explorer page.
