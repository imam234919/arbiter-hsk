// Fork test for ArbiterVaultV2 direct pool swaps (HSK testnet fork).
// Deploys V2, funds it with WHSK, executes live direct swaps against the
// real USDT/WHSK pool, and verifies caps + accounting. Keep this test — it
// is the regression test for the direct-swap path.
// Run: forge test --fork-url https://testnet.hsk.xyz --match-contract ArbiterVaultV2ForkTest
// NOTE: these tests REQUIRE --fork-url. A plain `forge test` runs them on an
// empty local chain and setUp() reverts (the agent holds no WHSK there) —
// that single failure is expected, not a regression. V1 unit tests run
// locally: `forge test --match-contract ArbiterVaultTest` (13/13).
pragma solidity 0.8.26;

import {Test, console} from "forge-std/Test.sol";
import {ArbiterVaultV2} from "../contracts/ArbiterVaultV2.sol";

interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}

contract ArbiterVaultV2ForkTest is Test {
    address constant POOL = 0xff2b7E501C870980Bf5641B4a70D0F9fb0f6f6ab;
    address constant WHSK = 0xCA8aAceEC5Db1e91B9Ed3a344bA026c4a2B3ebF6;
    address constant USDT = 0x98B6173A8B7DFc52ce8bc88f1184a918A1CCaa4F;
    address constant AGENT = 0x1e6738E89dD641b310B3A12dF860EDCD57Ea37cA;

    ArbiterVaultV2 vault;

    function setUp() external {
        vault = new ArbiterVaultV2(AGENT, WHSK, 0.01 ether, 0.05 ether, 0.02 ether, 0.01 ether);
        // Fund the vault with 0.02 WHSK from the agent's fork balance.
        vm.prank(AGENT);
        IERC20(WHSK).transfer(address(vault), 0.02 ether);
    }

    function testDirectSwapSellBase() external {
        uint256 usdtBefore = IERC20(USDT).balanceOf(address(vault));
        vm.prank(AGENT);
        uint256 out = vault.executeDirectSwap(POOL, false, 0.001 ether, 0, 0.07 ether);
        console.log("WHSK->USDT out:", out);
        assertGt(out, 0.07 ether);
        assertEq(IERC20(USDT).balanceOf(address(vault)), usdtBefore + out);
        assertEq(vault.baseBalance(), 0.02 ether - 0.001 ether);
    }

    function testDirectSwapRoundTrip() external {
        vm.prank(AGENT);
        uint256 out1 = vault.executeDirectSwap(POOL, false, 0.001 ether, 0, 0.07 ether);
        console.log("sell out (USDT):", out1);
        // Buy back with 0.01 USDT (maxTradeSize is 0.01 ether raw units).
        vm.prank(AGENT);
        uint256 out2 = vault.executeDirectSwap(POOL, true, 0.01 ether, 0, 0);
        console.log("buy out (WHSK):", out2);
        assertGt(out2, 0);
        // Loss accounting: sold 0.001 WHSK, bought back ~0.000128 -> net loss < cap.
        assertLt(vault.dailyLoss(vault.currentDay()), 0.02 ether);
    }

    function testDirectSwapRejectsFakePool() external {
        // An EOA as "pool" reverts with no data (no code to call token0()).
        vm.prank(AGENT);
        vm.expectRevert();
        vault.executeDirectSwap(address(0x1234), false, 0.001 ether, 0, 0);
    }

    function testDirectSwapRejectsNonPoolContract() external {
        // A contract that looks like a pool (token0/token1/fee) but is not
        // the factory's pool for that pair must revert with InvalidPool.
        MockPool fake = new MockPool();
        vm.prank(AGENT);
        vm.expectRevert(ArbiterVaultV2.InvalidPool.selector);
        vault.executeDirectSwap(address(fake), false, 0.001 ether, 0, 0);
    }

    function testDirectSwapRejectsOversize() external {
        vm.prank(AGENT);
        vm.expectRevert(
            abi.encodeWithSelector(ArbiterVaultV2.TradeTooLarge.selector, 0.02 ether, 0.01 ether)
        );
        vault.executeDirectSwap(POOL, false, 0.02 ether, 0, 0);
    }
}

/// Minimal pool look-alike: right token0/token1/fee, but not the factory's
/// pool — used to prove the InvalidPool guard fires.
contract MockPool {
    function token0() external pure returns (address) {
        return 0x98B6173A8B7DFc52ce8bc88f1184a918A1CCaa4F;
    }

    function token1() external pure returns (address) {
        return 0xCA8aAceEC5Db1e91B9Ed3a344bA026c4a2B3ebF6;
    }

    function fee() external pure returns (uint24) {
        return 500;
    }
}
