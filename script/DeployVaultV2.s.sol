// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// Deploy ArbiterVaultV2 to HSK Chain testnet (chain 133).
// Usage (from repo root, key NEVER committed — lives in .keys/):
//   PRIVATE_KEY=$(python3 -c "import json;print(json.load(open('.keys/agent-testnet-key.json'))['privateKey'])") \
//     forge script script/DeployVaultV2.s.sol --rpc-url https://testnet.hsk.xyz --broadcast
// Testnet only. NEVER run against mainnet.

import {Script, console} from "forge-std/Script.sol";
import {ArbiterVaultV2} from "../contracts/ArbiterVaultV2.sol";

contract DeployVaultV2 is Script {
    // WHSK on HSK testnet (verified Day 1 via subgraph).
    address constant BASE_TOKEN = 0xCA8aAceEC5Db1e91B9Ed3a344bA026c4a2B3ebF6;
    // Agent wallet (owner) — throwaway testnet keypair, generated Day 1.
    address constant AGENT = 0x1e6738E89dD641b310B3A12dF860EDCD57Ea37cA;

    // Caps (raw units of the base token, WHSK 18 decimals):
    //   maxTradeSize 0.01, dailyVolume 0.05, dailyLoss 0.02, maxDrawdown 0.01.
    // dailyLossLimit >= maxTradeSize by design (see ArbiterVaultV2 comments).
    uint256 constant MAX_TRADE_SIZE = 0.01 ether;
    uint256 constant DAILY_VOLUME = 0.05 ether;
    uint256 constant DAILY_LOSS = 0.02 ether;
    uint256 constant MAX_DRAWDOWN = 0.01 ether;

    function run() external {
        uint256 deployerKey = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerKey);
        require(deployer == AGENT, "deployer key is not the agent wallet");

        vm.startBroadcast(deployerKey);
        ArbiterVaultV2 vault = new ArbiterVaultV2(
            AGENT, BASE_TOKEN, MAX_TRADE_SIZE, DAILY_VOLUME, DAILY_LOSS, MAX_DRAWDOWN
        );
        vm.stopBroadcast();

        console.log("ArbiterVaultV2 deployed:", address(vault));
        console.log("owner:", vault.owner());
        console.log("baseToken:", vault.baseToken());
        console.log("maxTradeSize:", vault.maxTradeSize());
        console.log("dailyVolumeLimit:", vault.dailyVolumeLimit());
        console.log("dailyLossLimit:", vault.dailyLossLimit());
        console.log("maxDrawdown:", vault.maxDrawdown());
    }
}
