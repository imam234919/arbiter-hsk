// Arbiter — HSK Chain Horizon Hackathon, Track 1 (AI Agent Trading)
// Network + HSKSwap testnet configuration.
// ALL values verified on-chain / via the HSKSwap testnet subgraph on 2026-11-28.
// Testnet only. No mainnet addresses here on purpose.

export const HSK_TESTNET = {
  chainId: 133,
  name: "HSK Chain Testnet",
  rpcUrl: "https://testnet.hsk.xyz",
  explorer: "https://testnet-explorer.hsk.xyz",
  // Faucet: https://faucet.hskchain.net/faucet (official, reCAPTCHA v2 required)
  // Backup: https://thirdweb.com/hashkey-chain-testnet (0.01 HSK/day, Cloudflare Turnstile)
} as const;

// HSKSwap (Uniswap V3 fork) — testnet factory is the canonical V3 factory address.
// QuoterV2 / SwapRouter02 testnet addresses are NOT yet published anywhere we
// could verify — Day-1 price reads use the pool's slot0() directly (no quoter needed).
export const HSKSwap_TESTNET = {
  factory: "0x1f98431c8ad98523631ae4a59f267346ea31f984" as const,
  // TODO: verify testnet QuoterV2 + SwapRouter02 addresses (HSKSwap app/docs) before live swaps.
  quoterV2: null as string | null,
  swapRouter02: null as string | null,
} as const;

export type PoolConfig = {
  label: string;
  address: `0x${string}`;
  token0: { address: `0x${string}`; symbol: string; decimals: number };
  token1: { address: `0x${string}`; symbol: string; decimals: number };
  feeTier: number;
};

// Pools verified live via the testnet subgraph
// (https://graphnode-testnet.hashkeychain.net/subgraphs/name/uniswap-v3/hsk-test)
// on 2026-11-28. 79 pools total. NOTE: there is NO WBTC pool on testnet at all.
export const POOLS: PoolConfig[] = [
  {
    label: "dHSK/dUSDT",
    address: "0x011b7b610734977d1eeb9af48af1475e1c719c8f",
    token0: { address: "0xdf8652fb90d55dc23f59b6ec7bdd8a383d37b9fb", symbol: "dHSK", decimals: 18 },
    token1: { address: "0xf2329f532f51e6773b3f9fcdfb8a8bc42c215895", symbol: "dUSDT", decimals: 6 },
    feeTier: 3000,
  },
  {
    label: "USDT/WHSK",
    address: "0xff2b7e501c870980bf5641b4a70d0f9fb0f6f6ab",
    token0: { address: "0x98b6173a8b7dfc52ce8bc88f1184a918a1ccaa4f", symbol: "USDT", decimals: 18 },
    token1: { address: "0xca8aaceec5db1e91b9ed3a344ba026c4a2b3ebf6", symbol: "WHSK", decimals: 18 },
    feeTier: 500,
  },
  {
    label: "mWHSK/mUSDT",
    address: "0x0bc113fa9ceaf79e91614b85310e1ebc67767ffe",
    token0: { address: "0x3e56df9b7b44d4cb6f65258d9d67eecfc484076b", symbol: "mWHSK", decimals: 18 },
    token1: { address: "0xeb21a034502b294c2a42be1f60c964a48af88db3", symbol: "mUSDT", decimals: 6 },
    feeTier: 3000,
  },
];

// Agent wallet: throwaway testnet-only keypair, generated 2026-11-28.
// Private key lives in .keys/agent-testnet-key.json (mode 600, gitignored).
// NEVER use on mainnet. Address is public, key never leaves this machine.
export const AGENT_ADDRESS = "0x1e6738E89dD641b310B3A12dF860EDCD57Ea37cA" as const;
