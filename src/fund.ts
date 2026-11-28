// Fund an ArbiterVault with test tokens — Day 3.
// Path: wrap native testnet HSK -> WHSK (WETH9-style deposit), then transfer
// WHSK to the Vault. Testnet only, $0. Key from .keys/ (mode 600, gitignored).
// Usage: npx tsx src/fund.ts [--wrap 0.05] [--to-vault 0.02] [--vault 0x...]

import { createPublicClient, createWalletClient, http, parseEther, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { readFileSync } from "node:fs";
import { HSK_TESTNET, AGENT_ADDRESS } from "./config.js";

const WHSK = "0xca8aaceec5db1e91b9ed3a344ba026c4a2b3ebf6" as const;
const VAULT_V1 = "0xD4E9f35abc5355054E135ae80F427AD1Cc0eC5CE" as const;

const WETH9_ABI = [
  { type: "function", name: "deposit", stateMutability: "payable", inputs: [], outputs: [] },
  { type: "function", name: "withdraw", stateMutability: "nonpayable", inputs: [{ name: "wad", type: "uint256" }], outputs: [] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "account", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "transfer", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "value", type: "uint256" }], outputs: [{ type: "bool" }] },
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
  const wrapAmount = parseEther(arg("--wrap", "0.05"));
  const toVault = parseEther(arg("--to-vault", "0.02"));
  const VAULT = arg("--vault", VAULT_V1) as `0x${string}`;

  const keyJson = JSON.parse(readFileSync(".keys/agent-testnet-key.json", "utf8"));
  const account = privateKeyToAccount(keyJson.privateKey as `0x${string}`);
  if (account.address.toLowerCase() !== AGENT_ADDRESS.toLowerCase()) {
    throw new Error(`key address ${account.address} != agent ${AGENT_ADDRESS}`);
  }

  const publicClient = createPublicClient({ chain, transport: http(HSK_TESTNET.rpcUrl) });
  const walletClient = createWalletClient({ account, chain, transport: http(HSK_TESTNET.rpcUrl) });

  const hskBefore = await publicClient.getBalance({ address: account.address });
  console.log(`agent HSK before: ${formatEther(hskBefore)}`);
  if (hskBefore < wrapAmount + parseEther("0.001")) {
    throw new Error("not enough HSK to wrap + gas");
  }

  console.log(`wrapping ${formatEther(wrapAmount)} HSK -> WHSK ...`);
  const wrapHash = await walletClient.writeContract({
    address: WHSK,
    abi: WETH9_ABI,
    functionName: "deposit",
    value: wrapAmount,
  });
  console.log("wrap tx:", wrapHash);
  await publicClient.waitForTransactionReceipt({ hash: wrapHash });
  const whskAgent = await publicClient.readContract({
    address: WHSK, abi: WETH9_ABI, functionName: "balanceOf", args: [account.address],
  });
  console.log(`agent WHSK after wrap: ${formatEther(whskAgent)}`);

  console.log(`transferring ${formatEther(toVault)} WHSK -> Vault ${VAULT} ...`);
  const transferHash = await walletClient.writeContract({
    address: WHSK,
    abi: WETH9_ABI,
    functionName: "transfer",
    args: [VAULT, toVault],
  });
  console.log("transfer tx:", transferHash);
  await publicClient.waitForTransactionReceipt({ hash: transferHash });

  const whskVault = await publicClient.readContract({
    address: WHSK, abi: WETH9_ABI, functionName: "balanceOf", args: [VAULT],
  });
  const hskAfter = await publicClient.getBalance({ address: account.address });
  console.log(`vault WHSK: ${formatEther(whskVault)}`);
  console.log(`agent HSK after: ${formatEther(hskAfter)}`);
  console.log("DONE");
}

main().catch((e) => {
  console.error("FUND FAILED:", e);
  process.exit(1);
});
