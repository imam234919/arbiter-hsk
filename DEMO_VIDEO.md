# Arbiter — Demo video (recorded Sat 28 Nov 2026)

HSK Chain Horizon Hackathon · Track 1: AI Agent Trading.
Submission target: Wed 3 Dec 2026 09:00 WIB (hard deadline 11:00 WIB).

## File

- **Video:** `demo/arbiter-demo.mp4` — **3 min 8 s (188.3 s), 1280×720, 15 fps, H.264 + AAC, 8.1 MB**
- **Narration:** single voice (Helio), verbatim from `docs/DEMO_SCRIPT.md`
  (7 segments, one per script beat; total 188.1 s of speech).
- **Script:** `docs/DEMO_SCRIPT.md` — followed exactly.

## What each shot shows

| # | Time | Shot | Source |
|---|------|------|--------|
| 1 | 0:00–0:19 | Dashboard top: Vault V2 live balances (0.01912796 WHSK + 0.06806912 USDT), pools, caps | localhost:8080, live on-chain reads |
| 2 | 0:19–0:50 | Dashboard tour: slow scroll through pools, caps, trade log (both live swaps), loop decisions | localhost:8080 |
| 3 | 0:50–1:26 | Live loop run (3 cycles × 8 s, all HOLD — flat pools, discipline) then DAY3.md "Live live swaps — verified on-chain" table | terminal page + GitHub DAY3.md |
| 4 | 1:26–1:57 | KILLSWITCH_DEMO.md results table (7/7 PASS) + scratch Vault addresses | GitHub docs/KILLSWITCH_DEMO.md |
| 5 | 1:57–2:22 | Control panel, live: Pause clicked (badge flips to PAUSED), drift threshold set to 1.5%, Force BUY once, command log entries appear | localhost:8080 (control file reset to defaults afterwards) |
| 6 | 2:22–2:55 | README Risks section (mainnet HSK, 0.1 HSK/24h faucet, thin pools, NIM, KYC) | GitHub repo README |
| 7 | 2:55–3:08 | Repo page top (imam234919/arbiter-hsk, 6 commits, main 8c8b8e5) | GitHub repo page |

## Fallbacks used (script's own fallback plan)

- **Testnet explorer unreachable from this VM** (testnet-explorer.hsk.xyz:
  TLS opens, HTTP never answers — confirmed again during recording).
  Per the script's fallback, the explorer shots were replaced with the
  evidence docs on GitHub: the Day-3 swap tx hashes are shown in DAY3.md
  ("Live live swaps — verified on-chain") and the reverted-tx evidence in
  docs/KILLSWITCH_DEMO.md. No explorer footage in the video.
- **Terminal shot:** no terminal emulator exists on this VM, so the live
  loop output was shown in a browser "terminal" page
  (`demo/terminal.html`) that polls the real, live `npm run loop` output
  (`demo/loop-run.log`, 3 cycles × 8 s, run during the recording).
  The output is genuine — cycle lines, block numbers, HOLD decisions.
- **Shot 3 edit:** the first assembly had ~11 s of blank white GitHub
  loading page inside segment 3 (GitHub paints slowly through this VM's
  proxy). Segment 3 was re-cut from the same footage: terminal clip
  (0:00–0:21.5 of the shot) + DAY3.md clip (0:38–0:50), skipping the
  loading gap; the last ~3.2 s freeze on the swaps table. No blank
  frames remain in the final video (verified frame-by-frame).

## Problems solved while recording

- **Chrome had no working network at first:** this VM's egress proxy
  needs auth and does TLS interception. Fix: a tiny local forwarding
  proxy (`/tmp/video-tools/fwd-proxy.js`, reads auth from env at runtime,
  never written to disk) on 127.0.0.1:3129 + Chrome
  `--ignore-certificate-errors`. After that, the dashboard's live RPC
  reads and GitHub both loaded in Chrome.
- **First takes had blank lead-ins** (cold Chrome start ~9 s; GitHub
  ~10–12 s to paint). Re-recorded shots 1, 2, 3, 4, 6, 7 with
  content-aware waits (wait for live Vault data / visible doc text
  before acting); black heads trimmed in assembly.
- **Forward proxy crashed once** on a plain-HTTP request (Node rejected
  the forwarded `Host` header); fixed by stripping it and adding an
  uncaught-exception handler, then restarted.

## Verification

- Every segment frame-checked in the final mp4 (dashboard, terminal,
  DAY3 swaps table, kill-switch table, control panel PAUSED + log,
  README Risks, repo page) — all render correctly, no black/blank
  frames.
- Video stream 188.27 s, audio stream 188.26 s — in sync.
- Production Vault V2 was never touched; all demo actions were paper
  trades or the already-killed scratch Vault's recorded evidence.
  Control file left at defaults (paused=false, ±0.5%, 0.001, NONE).
- $0 spent, testnet only, no mainnet touched, no DoraHacks account,
  no submission, no NIM call.

## Recording setup (reproducible)

- Xvfb `:99` 1280×720, `ffmpeg -f x11grab` 15 fps; Chromium driven by
  Playwright (`/tmp/video-tools/drive.mjs`, one shot per run);
  narration via `/opt/hatch/bin/tts speak` (voice `avocado_v2:MAI_03`);
  assembled with ffmpeg (trim black heads, mux per segment, concat).
- Raw shots: `demo/shots/shot*.mkv` (gitignored); per-segment muxes
  `demo/seg*.mp4` (gitignored); narration `demo/audio/seg*.mp3`
  (gitignored).

## Still to do before submission

1. DoraHacks account + submission form (target Wed 3 Dec 09:00 WIB).
2. Faucet re-claim ~07:00 WIB Sun 29 Nov only if more gas is needed
   (agent still holds ~0.02 HSK — likely unnecessary).
3. Unchanged critical risk: prize claim needs a mainnet HSK deploy;
   no free source of mainnet HSK exists.
