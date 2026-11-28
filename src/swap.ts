// Execute a live testnet swap through the ArbiterVaultV2 — Day 3.
// Uses executeDirectSwap (direct V3 pool swap, no router): HSKSwap's testnet
// has NO standard SwapRouter02 — verified on-chain Day 3 (the dominant swap
// sender 0xa691... has factory()/WETH9() but no exactInputSingle; its
// V2-style swap routes through V2 pairs that do not exist here). The Vault
// talks to the pool directly and its uniswapV3SwapCallback pays the pool.
// Reads the live slot0 price, computes a slippage-guarded amountOutMinimum,
// SIMULATES first (eth_call), then broadcasts. Testnet only, $0.
// Usage:
//   npx tsx src/swap.ts --in WHSK --out USDT --amount 0.001 --fee 500
//   npx tsx src/swap.ts --in USDT --out WHSK --amount 0.01 --fee 500

import { createPublicClient, createWalletClient, http, parseEther, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { readFileSync } from "node:fs";
import { HSK_TESTNET, POOLS, AGENT_ADDRESS } from "./config.js";
import { makeClient, readPool } from "./pools.js";

const VAULT = "0x7dE07Fc21Ea8E06146B1cd9ce446BceDF6a3bf80" as const; // ArbiterVaultV2 (deployed Day 3)
const POOL = "0xff2b7e501c870980bf5641b4a70d0f9fb0f6f6ab" as const; // USDT/WHSK, fee 500

const VAULT_ABI = [
  { type: "function", name: "executeDirectSwap", stateMutability: "nonpayable",
    inputs: [
      { name: "pool", type: "address" }, { name: "zeroForOne", type: "bool" },
      { name: "amountSpecified", type: "int256" }, { name: "sqrtPriceLimitX96", type: "uint160" },
      { name: "amountOutMinimum", type: "uint256" },
    ], outputs: [{ name: "amountOut", type: "uint256" }] },
  { type: "function", name: "baseBalance", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "highWaterMark", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "currentDrawdown", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
] as const;

const ERC20_ABI = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "account", type: "address" }], outputs: [{ type: "uint256" }] },
] as const;

const chain = {
  id: HSK_TESTNET.chainId,
  name: HSK_TESTNET.name,
  nativeCurrency: { name: "HSK", symbol: "HSK", decimals: 18 },
  rpcUrls: { default: { http: [HSK_TESTNET.rpcUrl] } },
} as const;

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main() {
  const tokenInSym = arg("--in", "WHSK");
  const tokenOutSym = arg("--out", "USDT");
  const amountHuman = arg("--amount", "0.001");
  const fee = Number(arg("--fee", "500"));
  if (fee !== 500) throw new Error("this script targets the USDT/WHSK fee-500 pool only");

  const pool = POOLS.find((p) => p.label === "USDT/WHSK");
  if (!pool) throw new Error("USDT/WHSK pool not in config");
  // token0 = USDT, token1 = WHSK. Selling token1 (WHSK) => zeroForOne=false.
  const zeroForOne = tokenInSym === "USDT";
  const tokenIn = zeroForOne ? pool.token0 : pool.token1;
  const tokenOut = zeroForOne ? pool.token1 : pool.token0;
  const amountIn = parseEther(amountHuman);

  const keyJson = JSON.parse(readFileSync(".keys/agent-testnet-key.json", "utf8"));
  const account = privateKeyToAccount(keyJson.privateKey as `0x${string}`);
  if (account.address.toLowerCase() !== AGENT_ADDRESS.toLowerCase()) {
    throw new Error("key address mismatch");
  }
  const publicClient = createPublicClient({ chain, transport: http(HSK_TESTNET.rpcUrl) });
  const walletClient = createWalletClient({ account, chain, transport: http(HSK_TESTNET.rpcUrl) });

  // Live price from slot0: price1per0 = token1 per token0 = WHSK per USDT.
  const quote = await readPool(makeClient(), pool, await publicClient.getBlockNumber());
  const usdtPerWhsk = 1 / quote.price1per0;
  console.log(`pool ${quote.pool}: tick ${quote.tick}, 1 WHSK = ${usdtPerWhsk.toFixed(4)} USDT (slot0)`);
  const expectedOutHuman = tokenInSym === "WHSK"
    ? Number(amountHuman) * usdtPerWhsk * (1 - fee / 1e6)
    : Number(amountHuman) / usdtPerWhsk * (1 - fee / 1e6);
  const minOutHuman = expectedOutHuman * 0.97; // 3% slippage guard
  const amountOutMinimum = parseEther(Math.max(minOutHuman, 0).toFixed(18));
  console.log(`direct swap ${amountHuman} ${tokenInSym} -> ${tokenOutSym} (zeroForOne=${zeroForOne}): expected out ~${expectedOutHuman.toFixed(6)}, min ${minOutHuman.toFixed(6)}`);
  console.log(`vault ${VAULT}, pool ${POOL}`);

  const args = [POOL, zeroForOne, BigInt(amountIn), 0n, amountOutMinimum] as const;

  // 1. Simulate (eth_call) — catches cap/pool reverts before spending gas.
  console.log("simulating executeDirectSwap ...");
  const { result: simOut } = await publicClient.simulateContract({
    account, address: VAULT, abi: VAULT_ABI, functionName: "executeDirectSwap", args,
  });
  console.log(`simulation OK, expected amountOut: ${formatEther(simOut)} ${tokenOutSym}`);

  // 2. Broadcast.
  const hash = await walletClient.writeContract({
    address: VAULT, abi: VAULT_ABI, functionName: "executeDirectSwap", args,
  });
  console.log("swap tx:", hash);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  console.log(`mined in block ${receipt.blockNumber}, status ${receipt.status}, gas ${receipt.gasUsed}`);

  // 3. Verify post-trade balances.
  const [balIn, balOut, baseBal, hwm, dd] = await Promise.all([
    publicClient.readContract({ address: tokenIn.address, abi: ERC20_ABI, functionName: "balanceOf", args: [VAULT] }),
    publicClient.readContract({ address: tokenOut.address, abi: ERC20_ABI, functionName: "balanceOf", args: [VAULT] }),
    publicClient.readContract({ address: VAULT, abi: VAULT_ABI, functionName: "baseBalance" }),
    publicClient.readContract({ address: VAULT, abi: VAULT_ABI, functionName: "highWaterMark" }),
    publicClient.readContract({ address: VAULT, abi: VAULT_ABI, functionName: "currentDrawdown" }),
  ]);
  console.log(`vault ${tokenInSym}: ${formatEther(balIn)} | vault ${tokenOutSym}: ${formatEther(balOut)}`);
  console.log(`vault baseBalance: ${formatEther(baseBal)} | highWaterMark: ${formatEther(hwm)} | drawdown: ${formatEther(dd)}`);
  console.log(`explorer: ${HSK_TESTNET.explorer}/tx/${hash}`);
  console.log("DONE");
}

main().catch((e) => {
  console.error("SWAP FAILED:", e);
  process.exit(1);
});
