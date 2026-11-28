// Day-1 skeleton: read live prices from HSKSwap testnet pools (slot0) + agent balance.
// Usage: npm run quote
// Cost: $0 (read-only eth_call against the public testnet RPC).

import { createPublicClient, http, formatEther } from "viem";
import { AGENT_ADDRESS, HSK_TESTNET } from "./config.js";
import { readAllPools } from "./pools.js";

async function main() {
  const client = createPublicClient({ transport: http(HSK_TESTNET.rpcUrl) });
  const chainId = await client.getChainId();
  const balance = await client.getBalance({ address: AGENT_ADDRESS });
  const { blockNumber, quotes } = await readAllPools();

  console.log(
    JSON.stringify(
      {
        chain: HSK_TESTNET.name,
        chainId,
        blockNumber: blockNumber.toString(),
        rpc: HSK_TESTNET.rpcUrl,
        agent: AGENT_ADDRESS,
        agentBalanceHSK: formatEther(balance),
        pools: quotes.map((q) => ({
          pool: q.pool,
          address: q.address,
          fee: q.fee,
          tick: q.tick,
          liquidity: q.liquidity,
          [`price_${q.token1Symbol}_per_${q.token0Symbol}`]: q.price1per0,
          [`price_${q.token0Symbol}_per_${q.token1Symbol}`]: q.price0per1,
        })),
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
