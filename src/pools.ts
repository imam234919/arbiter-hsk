// Shared pool-reading helpers for Arbiter.
// Reads live slot0 prices from HSKSwap testnet pools (Uniswap V3 fork).
// No QuoterV2 needed — slot0() gives sqrtPriceX96 directly.
// Testnet only. Read-only (eth_call), $0.

import { createPublicClient, http } from "viem";
import { HSK_TESTNET, POOLS, type PoolConfig } from "./config.js";

export const POOL_ABI = [
  {
    type: "function",
    name: "slot0",
    stateMutability: "view",
    inputs: [],
    outputs: [
      { name: "sqrtPriceX96", type: "uint160" },
      { name: "tick", type: "int24" },
      { name: "observationIndex", type: "uint16" },
      { name: "observationCardinality", type: "uint16" },
      { name: "observationCardinalityNext", type: "uint16" },
      { name: "feeProtocol", type: "uint8" },
      { name: "unlocked", type: "bool" },
    ],
  },
  { type: "function", name: "token0", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "token1", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "fee", stateMutability: "view", inputs: [], outputs: [{ type: "uint24" }] },
  { type: "function", name: "liquidity", stateMutability: "view", inputs: [], outputs: [{ type: "uint128" }] },
] as const;

export type PoolQuote = {
  pool: string;
  address: `0x${string}`;
  token0Symbol: string;
  token1Symbol: string;
  fee: number;
  tick: number;
  liquidity: string;
  price1per0: number; // token1 per token0 (human units)
  price0per1: number | null;
  blockNumber: bigint;
};

// Exact BigInt price from sqrtPriceX96:
//   token1_per_token0 (human) = (sqrtPriceX96 / 2^96)^2 * 10^(dec0 - dec1)
export function priceFromSqrt(sqrtPriceX96: bigint, dec0: number, dec1: number): number {
  const Q96 = 2n ** 96n;
  const SCALE = 10n ** 18n;
  const scaled = (sqrtPriceX96 * sqrtPriceX96 * 10n ** BigInt(dec0 - dec1) * SCALE) / (Q96 * Q96);
  return Number(scaled) / 1e18;
}

export function makeClient() {
  return createPublicClient({ transport: http(HSK_TESTNET.rpcUrl) });
}

export async function readPool(
  client: ReturnType<typeof makeClient>,
  pool: PoolConfig,
  blockNumber: bigint,
): Promise<PoolQuote> {
  const [slot0, token0, token1, fee, liquidity] = await Promise.all([
    client.readContract({ address: pool.address, abi: POOL_ABI, functionName: "slot0" }),
    client.readContract({ address: pool.address, abi: POOL_ABI, functionName: "token0" }),
    client.readContract({ address: pool.address, abi: POOL_ABI, functionName: "token1" }),
    client.readContract({ address: pool.address, abi: POOL_ABI, functionName: "fee" }),
    client.readContract({ address: pool.address, abi: POOL_ABI, functionName: "liquidity" }),
  ]);
  const [sqrtPriceX96, tick] = slot0;
  const price1per0 = priceFromSqrt(sqrtPriceX96, pool.token0.decimals, pool.token1.decimals);
  return {
    pool: pool.label,
    address: pool.address,
    token0Symbol: pool.token0.symbol,
    token1Symbol: pool.token1.symbol,
    fee: Number(fee),
    tick: Number(tick),
    liquidity: liquidity.toString(),
    price1per0,
    price0per1: price1per0 === 0 ? null : 1 / price1per0,
    blockNumber,
  };
}

export async function readAllPools(): Promise<{ blockNumber: bigint; quotes: PoolQuote[] }> {
  const client = makeClient();
  const blockNumber = await client.getBlockNumber();
  const quotes = await Promise.all(POOLS.map((p) => readPool(client, p, blockNumber)));
  return { blockNumber, quotes };
}
