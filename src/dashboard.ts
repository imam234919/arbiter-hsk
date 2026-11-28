// Dashboard data generator — Day 3.
// Reads local logs (loop decisions, paper portfolio) and the recorded live
// swap txs, and writes dashboard/data.json. The dashboard page itself reads
// LIVE on-chain state (balances, prices, TradeExecuted events) directly from
// the public testnet RPC in the browser, so the page is live without a
// backend. This script only supplies static context + loop history.
// Usage: npm run dashboard   (regenerates dashboard/data.json)

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const VAULT_V1 = "0xD4E9f35abc5355054E135ae80F427AD1Cc0eC5CE";
const VAULT_V2 = "0x7dE07Fc21Ea8E06146B1cd9ce446BceDF6a3bf80";
const AGENT = "0x1e6738E89dD641b310B3A12dF860EDCD57Ea37cA";
const EXPLORER = "https://testnet-explorer.hsk.xyz";
const RPC = "https://testnet.hsk.xyz";

function countLines(path: string): number {
  if (!existsSync(path)) return 0;
  const s = readFileSync(path, "utf8").trim();
  return s ? s.split("\n").length : 0;
}

function tailJsonl(path: string, n: number): unknown[] {
  if (!existsSync(path)) return [];
  const lines = readFileSync(path, "utf8").trim().split("\n").filter(Boolean);
  return lines.slice(-n).map((l) => {
    try {
      return JSON.parse(l);
    } catch {
      return null;
    }
  }).filter(Boolean);
}

const decisions = tailJsonl("data/decisions.jsonl", 30);
const observations = countLines("data/observations.jsonl");
const portfolio = existsSync("data/paper-portfolio.json")
  ? JSON.parse(readFileSync("data/paper-portfolio.json", "utf8"))
  : null;

const data = {
  generatedAt: new Date().toISOString(),
  chain: { id: 133, name: "HSK Chain Testnet", rpc: RPC, explorer: EXPLORER },
  agent: AGENT,
  vaults: {
    v1: {
      address: VAULT_V1,
      note: "ArbiterVault (router-based) — router does not exist on this testnet, superseded by V2",
      deployedTx: "0xd1447510d63222f6d3bfeffb6f9a96f13642d0cab4afaae0154b7429cf37128e",
      deployedBlock: 36318852,
    },
    v2: {
      address: VAULT_V2,
      note: "ArbiterVaultV2 (direct V3 pool swaps) — live",
      deployedTx: "0x1e561e8d8e42221c7efb4188ae03fba96443bb1941f36de31380dc041667c6ab",
      deployedBlock: 36318735,
    },
  },
  caps: { maxTradeSize: "0.01", dailyVolumeLimit: "0.05", dailyLossLimit: "0.02", maxDrawdown: "0.01", unit: "WHSK (ether units)" },
  pools: [
    { label: "USDT/WHSK", address: "0xff2b7e501c870980bf5641b4a70d0f9fb0f6f6ab", fee: 500, token0: "USDT", token1: "WHSK" },
    { label: "dHSK/dUSDT", address: "0x011b7b610734977d1eeb9af48af1475e1c719c8f", fee: 3000, token0: "dHSK", token1: "dUSDT" },
    { label: "mWHSK/mUSDT", address: "0x0bc113fa9ceaf79e91614b85310e1ebc67767ffe", fee: 3000, token0: "mWHSK", token1: "mUSDT" },
  ],
  liveSwaps: [
    {
      vault: "v2",
      direction: "WHSK -> USDT",
      amountIn: "0.001 WHSK",
      amountOut: "0.078069125597118455 USDT",
      tx: "0x567ef1364ff487a33010b06e1ba87e7b34202c8f4195a03ddfdcafcfc9cc9d11",
      block: 36319536,
      gasUsed: 205367,
    },
    {
      vault: "v2",
      direction: "USDT -> WHSK",
      amountIn: "0.01 USDT",
      amountOut: "0.000127963776743416 WHSK",
      tx: "0x0aa727913f7fe23429870bc238e20db89804cef6a756e1bc1194ca8174ca3eff",
      block: 36319542,
      gasUsed: 154766,
    },
  ],
  funding: {
    vaultV2Initial: "0.02 WHSK (wrapped from 0.02 testnet HSK, tx 0x6c6ddcf130515fa65af70f6e85d8673b5655c0f642119ba0d1ce9140e96c6297; transfer tx 0x8d306d71973810509cace60e5db945884b509d9820c8d0c6b88d98f93624e531)",
    vaultV1Initial: "0.02 WHSK (Day 3, tx 0x2623326d45a9683bdae4c214ff3d24d03005e9f4cd3a23d6d60e406b4e20da84 / 0x9b30593ec43f779f5216dec2ac4956d19150077068a4630f2b52330bcd1829e6)",
  },
  loop: {
    observations,
    recentDecisions: decisions,
    paperPortfolio: portfolio,
    paperValueUSDT: 18.9115,
    note: "Pools flat through Day 3 (drift 0.00%) — loop correctly HOLDs; paper value ~18.9115 USDT.",
  },
  nim: {
    status: "not callable from the build session (no key in env; endpoint probe timed out). Module src/nim.ts is wired into the loop with rule-based fallback — it activates when NVIDIA_NIM_API_KEY is present.",
  },
  repo: "https://github.com/imam234919/arbiter-hsk",
  hackathon: "HSK Chain Horizon Hackathon — Track 1: AI Agent Trading. Deadline Thu 3 Dec 2026 11:00 WIB.",
};

mkdirSync("dashboard", { recursive: true });
writeFileSync("dashboard/data.json", JSON.stringify(data, null, 2));
console.log("wrote dashboard/data.json");
