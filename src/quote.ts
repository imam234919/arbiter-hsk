// Day-1 skeleton: read live prices from HSKSwap testnet pools (slot0) + agent balance.
// No QuoterV2 needed — slot0() gives sqrtPriceX96 directly from the pool contract.
// Usage: npm run quote
// Cost: $0 (read-only eth_call against the public testnet RPC).

import { createPublicClient, http, formatEther } from "viem";
import { AGENT_ADDRESS, HSK_TESTNET, POOLS, type PoolConfig } from "./config.js";

const POOL_ABI = [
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

// Exact BigInt price from sqrtPriceX96:
//   token1_per_token0 (human) = (sqrtPriceX96 / 2^96)^2 * 10^(dec0 - dec1)
function priceFromSqrt(sqrtPriceX96: bigint, dec0: number, dec1: number): number {
  const Q96 = 2n ** 96n;
  const SCALE = 10n ** 18n;
  const scaled = (sqrtPriceX96 * sqrtPriceX96 * 10n ** BigInt(dec0 - dec1) * SCALE) / (Q96 * Q96);
  return Number(scaled) / 1e18;
}

async function readPool(client: ReturnType<typeof createPublicClient>, pool: PoolConfig) {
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
    onChainToken0: token0,
    onChainToken1: token1,
    fee: Number(fee),
    tick: Number(tick),
    liquidity: liquidity.toString(),
    [`price_${pool.token1.symbol}_per_${pool.token0.symbol}`]: price1per0,
    [`price_${pool.token0.symbol}_per_${pool.token1.symbol}`]: price1per0 === 0 ? null : 1 / price1per0,
  };
}

async function main() {
  const client = createPublicClient({ transport: http(HSK_TESTNET.rpcUrl) });
  const chainId = await client.getChainId();
  const block = await client.getBlockNumber();
  const balance = await client.getBalance({ address: AGENT_ADDRESS });

  console.log(
    JSON.stringify(
      {
        chain: HSK_TESTNET.name,
        chainId,
        blockNumber: block.toString(),
        rpc: HSK_TESTNET.rpcUrl,
        agent: AGENT_ADDRESS,
        agentBalanceHSK: formatEther(balance),
        pools: await Promise.all(POOLS.map((p) => readPool(client, p))),
        note: "Testnet only. Prices are slot0 spot prices from thin testnet pools — not investment advice.",
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error("quote failed:", e instanceof Error ? e.message : String(e));
  process.exit(1);
});
