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

// HSKSwap (Uniswap V3 fork) — testnet factory VERIFIED on-chain Day 3
// (2026-11-28): the dominant swap sender 0xa6914E66690c6794244B5f66a09eAEbf66254237
// returns factory 0x2dC2c21D1049F786C535bF9d45F999dB5474f3A0, and all 3 tracked
// pools report it as their factory. The canonical 0x1f98431c... factory
// returns address(0) for getPool(USDT,WHSK,500) on this testnet — it is NOT
// the testnet factory (Day-1 note was wrong).
// SwapRouter02: NO standard SwapRouter02 exists on testnet. 0xa691... is a
// combined V2+V3 periphery (has multicall, swapExactTokensForTokens,
// increaseLiquidity, uniswapV3SwapCallback) but NO exactInputSingle /
// exactInput / exactOutput* selectors; its V2 functions route through V2
// pairs that do not exist here. Real swaps go through the custom wrapper
// 0xcc9a739459283cc0d621068bebf5aaf3dafb1568 (trade(address,uint256,uint256)).
// QuoterV2: NOT found anywhere verifiable — slot0() price reads are the
// working fallback. ArbiterVaultV2 swaps directly against the pool instead.
export const HSKSwap_TESTNET = {
  factory: "0x2dc2c21d1049f786c535bf9d45f999db5474f3a0" as const,
  quoterV2: null as string | null,
  swapRouter02: null as string | null,
  periphery: "0xa6914e66690c6794244b5f66a09eaebf66254237" as const,
  tradeWrapper: "0xcc9a739459283cc0d621068bebf5aaf3dafb1568" as const,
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
