// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {ArbiterVault, IERC20, ISwapRouter} from "../contracts/ArbiterVault.sol";

// Minimal mintable ERC-20 for tests.
contract MockERC20 is IERC20 {
    string public name;
    string public symbol;
    uint8 public decimals;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    constructor(string memory _name, string memory _symbol, uint8 _decimals) {
        name = _name;
        symbol = _symbol;
        decimals = _decimals;
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
        totalSupply += amount;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        require(balanceOf[msg.sender] >= amount, "insufficient");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        require(balanceOf[from] >= amount, "insufficient");
        require(allowance[from][msg.sender] >= amount, "allowance");
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }
}

// Mock Uniswap V3-style router: swaps at a fixed rate (tokenOut per tokenIn,
// scaled by 1e18). Reverts if the output would be below amountOutMinimum.
// The router must be pre-funded with tokenOut.
contract MockRouter is ISwapRouter {
    uint256 public rate; // tokenOut per tokenIn, 1e18 = 1:1

    constructor(uint256 _rate) {
        rate = _rate;
    }

    function setRate(uint256 _rate) external {
        rate = _rate;
    }

    function exactInputSingle(ExactInputSingleParams calldata p) external payable returns (uint256 amountOut) {
        amountOut = (p.amountIn * rate) / 1e18;
        require(amountOut >= p.amountOutMinimum, "slippage");
        require(IERC20(p.tokenOut).balanceOf(address(this)) >= amountOut, "router dry");
        IERC20(p.tokenIn).transferFrom(msg.sender, address(this), p.amountIn);
        IERC20(p.tokenOut).transfer(p.recipient, amountOut);
    }
}

contract ArbiterVaultTest is Test {
    ArbiterVault vault;
    MockERC20 base; // WHSK-like, 18 decimals
    MockERC20 quote; // USDT-like, 6 decimals (mock accounting is raw units)
    MockRouter router;

    address owner = address(0xA11CE);
    address stranger = address(0xBEEF);

    uint256 constant MAX_TRADE = 0.01 ether;
    uint256 constant DAILY_VOL = 0.05 ether;
    uint256 constant DAILY_LOSS = 0.02 ether; // >= MAX_TRADE: one max sale never breaches it alone
    uint256 constant MAX_DD = 0.01 ether;

    // Deploy a vault with custom caps (lets each test isolate one cap).
    function _vaultWith(uint256 maxTrade, uint256 dailyVol, uint256 dailyLoss, uint256 maxDd)
        internal
        returns (ArbiterVault v)
    {
        v = new ArbiterVault(owner, address(base), maxTrade, dailyVol, dailyLoss, maxDd);
        base.mint(address(v), 1 ether);
        quote.mint(address(v), 10_000_000 ether);
        v.syncHighWaterMark();
    }

    function setUp() public {
        base = new MockERC20("Wrapped HSK", "WHSK", 18);
        quote = new MockERC20("Mock USDT", "mUSDT", 6);
        router = new MockRouter(1e18); // 1:1 by default
        vault = new ArbiterVault(owner, address(base), MAX_TRADE, DAILY_VOL, DAILY_LOSS, MAX_DD);

        // Fund the vault with base + quote, and the router with both tokens.
        base.mint(address(vault), 1 ether);
        quote.mint(address(vault), 10_000_000 ether);
        base.mint(address(router), 10 ether);
        quote.mint(address(router), 100_000_000 ether);

        // High-water mark starts at the funded balance.
        vault.syncHighWaterMark();
        assertEq(vault.highWaterMark(), 1 ether);
    }

    function _trade(ArbiterVault v, address tokenIn, address tokenOut, uint256 amountIn, uint256 minOut)
        internal
        returns (uint256)
    {
        vm.prank(owner);
        return v.executeTrade(
            address(router), tokenIn, tokenOut, amountIn, minOut, 3000, 0, block.timestamp + 1 hours
        );
    }

    function _trade(address tokenIn, address tokenOut, uint256 amountIn, uint256 minOut) internal returns (uint256) {
        return _trade(vault, tokenIn, tokenOut, amountIn, minOut);
    }

    // 1. Happy path: trade within caps succeeds and accounting updates.
    function testTradeWithinCapsSucceeds() public {
        uint256 out = _trade(address(base), address(quote), 0.005 ether, 0);
        assertEq(out, 0.005 ether); // 1:1 rate, raw units
        (uint256 vol,,) = vault.dayStats(vault.currentDay());
        assertEq(vol, 0.005 ether);
        assertEq(base.balanceOf(address(vault)), 1 ether - 0.005 ether);
    }

    // 2. Single trade above maxTradeSize reverts.
    function testTradeAboveMaxSizeReverts() public {
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(ArbiterVault.TradeTooLarge.selector, 0.02 ether, MAX_TRADE));
        vault.executeTrade(address(router), address(base), address(quote), 0.02 ether, 0, 3000, 0, block.timestamp + 1 hours);
    }

    // 3. Daily volume cap: dedicated vault with the other caps slack, so
    //    only volume can bind. Alternate sell/buy (keeps base balance flat)
    //    until volume hits the limit; the next trade reverts; next day works.
    function testDailyVolumeCapBlocksThenResetsNextDay() public {
        ArbiterVault v = _vaultWith(MAX_TRADE, DAILY_VOL, 1 ether, 1 ether);
        _trade(v, address(base), address(quote), 0.01 ether, 0); // sell
        _trade(v, address(quote), address(base), 0.01 ether, 0); // buy back
        _trade(v, address(base), address(quote), 0.01 ether, 0);
        _trade(v, address(quote), address(base), 0.01 ether, 0);
        _trade(v, address(base), address(quote), 0.01 ether, 0); // volume = 0.05 = limit
        (uint256 vol,,) = v.dayStats(v.currentDay());
        assertEq(vol, DAILY_VOL);
        vm.prank(owner);
        vm.expectRevert(
            abi.encodeWithSelector(ArbiterVault.DailyVolumeExceeded.selector, 0.06 ether, DAILY_VOL)
        );
        v.executeTrade(address(router), address(base), address(quote), 0.01 ether, 0, 3000, 0, block.timestamp + 1 hours);

        vm.warp(block.timestamp + 1 days);
        uint256 out = _trade(v, address(base), address(quote), 0.01 ether, 0);
        assertEq(out, 0.01 ether);
    }

    // 4. Daily loss limit: dedicated vault with volume + drawdown slack.
    //    Each round trip sells base at 0.5x and buys back at 1:1, realising a
    //    0.005 loss per trip. After 3 trips loss is 0.015; the 4th trip's
    //    sale would push it to 0.025 > 0.02 limit -> revert.
    function testDailyLossLimitBlocksAfterLosingTrades() public {
        ArbiterVault v = _vaultWith(MAX_TRADE, 1 ether, DAILY_LOSS, 1 ether);
        router.setRate(0.5e18);
        _trade(v, address(base), address(quote), 0.01 ether, 0); // spent 0.01 base
        router.setRate(1e18);
        _trade(v, address(quote), address(base), 0.005 ether, 0); // buy back 0.005
        assertEq(v.dailyLoss(v.currentDay()), 0.005 ether);

        router.setRate(0.5e18);
        _trade(v, address(base), address(quote), 0.01 ether, 0);
        router.setRate(1e18);
        _trade(v, address(quote), address(base), 0.005 ether, 0);
        assertEq(v.dailyLoss(v.currentDay()), 0.01 ether);

        router.setRate(0.5e18);
        _trade(v, address(base), address(quote), 0.01 ether, 0);
        router.setRate(1e18);
        _trade(v, address(quote), address(base), 0.005 ether, 0);
        assertEq(v.dailyLoss(v.currentDay()), 0.015 ether);

        router.setRate(0.5e18);
        vm.prank(owner);
        vm.expectRevert(
            abi.encodeWithSelector(ArbiterVault.DailyLossExceeded.selector, 0.025 ether, DAILY_LOSS)
        );
        v.executeTrade(address(router), address(base), address(quote), 0.01 ether, 0, 3000, 0, block.timestamp + 1 hours);
    }

    // 5. Drawdown: isolated with a vault whose daily-loss limit is huge, so
    //    only the drawdown cap can bind. Selling base at 0.5x drops the
    //    balance 0.01 per trade; the second sale breaches maxDrawdown.
    function testDrawdownBlocksTrade() public {
        ArbiterVault vaultDD = _vaultWith(MAX_TRADE, DAILY_VOL, 1 ether, MAX_DD);
        assertEq(vaultDD.highWaterMark(), 1 ether);

        router.setRate(0.5e18);
        _trade(vaultDD, address(base), address(quote), 0.01 ether, 0); // balance 0.99, DD 0.01 = limit, OK
        assertEq(vaultDD.currentDrawdown(), 0.01 ether);
        vm.prank(owner);
        vm.expectRevert(
            abi.encodeWithSelector(ArbiterVault.DrawdownExceeded.selector, 0.02 ether, MAX_DD)
        );
        vaultDD.executeTrade(address(router), address(base), address(quote), 0.01 ether, 0, 3000, 0, block.timestamp + 1 hours);
    }

    // 6. Pause blocks trades; unpause resumes.
    function testPauseBlocksAndUnpauseResumes() public {
        vm.prank(owner);
        vault.pause();
        vm.prank(owner);
        vm.expectRevert(ArbiterVault.PausedVault.selector);
        vault.executeTrade(address(router), address(base), address(quote), 0.005 ether, 0, 3000, 0, block.timestamp + 1 hours);
        vm.prank(owner);
        vault.unpause();
        uint256 out = _trade(address(base), address(quote), 0.005 ether, 0);
        assertEq(out, 0.005 ether);
    }

    // 7. Kill is permanent; emergencyWithdraw works only after kill.
    function testKillIsPermanentAndEmergencyWithdrawWorks() public {
        vm.prank(owner);
        vm.expectRevert(ArbiterVault.NotKilled.selector);
        vault.emergencyWithdraw(address(base), 0.1 ether, owner);

        vm.prank(owner);
        vault.kill();
        vm.prank(owner);
        vm.expectRevert(ArbiterVault.KilledVault.selector);
        vault.executeTrade(address(router), address(base), address(quote), 0.005 ether, 0, 3000, 0, block.timestamp + 1 hours);

        uint256 before = base.balanceOf(owner);
        vm.prank(owner);
        vault.emergencyWithdraw(address(base), 0.1 ether, owner);
        assertEq(base.balanceOf(owner) - before, 0.1 ether);
    }

    // 8. Only the owner can trade / pause / set caps.
    function testOnlyOwnerCanExecute() public {
        vm.prank(stranger);
        vm.expectRevert(ArbiterVault.NotOwner.selector);
        vault.executeTrade(address(router), address(base), address(quote), 0.005 ether, 0, 3000, 0, block.timestamp + 1 hours);
        vm.prank(stranger);
        vm.expectRevert(ArbiterVault.NotOwner.selector);
        vault.pause();
        vm.prank(stranger);
        vm.expectRevert(ArbiterVault.NotOwner.selector);
        vault.setCaps(1, 1, 1, 1);
    }

    // 9. Caps ratchet down only — raising any cap reverts.
    function testCapsRatchetOnlyDown() public {
        vm.prank(owner);
        vm.expectRevert(ArbiterVault.CapsCanOnlyDecrease.selector);
        vault.setCaps(MAX_TRADE + 1, DAILY_VOL, DAILY_LOSS, MAX_DD);

        vm.prank(owner);
        vault.setCaps(MAX_TRADE / 2, DAILY_VOL, DAILY_LOSS, MAX_DD);
        assertEq(vault.maxTradeSize(), MAX_TRADE / 2);
    }

    // 10. Slippage protection: amountOutMinimum above what the router pays reverts.
    function testSlippageProtection() public {
        router.setRate(0.9e18);
        vm.prank(owner);
        vm.expectRevert(ArbiterVault.SwapFailed.selector);
        vault.executeTrade(address(router), address(base), address(quote), 0.01 ether, 0.01 ether, 3000, 0, block.timestamp + 1 hours);
    }

    // 11. High-water mark rises on a profitable trade (buying base cheap).
    function testHighWaterMarkRisesOnProfit() public {
        router.setRate(2e18); // quote buys base at 2x
        _trade(address(quote), address(base), 0.01 ether, 0); // +0.02 base
        assertEq(vault.highWaterMark(), 1.02 ether);
        assertEq(vault.currentDrawdown(), 0);
    }

    // 12. Fuzz: any amountIn within the drawdown cap succeeds; above the
    //     trade cap reverts.
    function testFuzzTradeSizeWithinCap(uint256 amountIn) public {
        amountIn = bound(amountIn, 1, MAX_DD); // keep drawdown + loss in bounds
        uint256 out = _trade(address(base), address(quote), amountIn, 0);
        assertEq(out, amountIn);
    }

    function testFuzzTradeSizeAboveCapReverts(uint256 amountIn) public {
        amountIn = bound(amountIn, MAX_TRADE + 1, 1 ether);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(ArbiterVault.TradeTooLarge.selector, amountIn, MAX_TRADE));
        vault.executeTrade(address(router), address(base), address(quote), amountIn, 0, 3000, 0, block.timestamp + 1 hours);
    }
}
