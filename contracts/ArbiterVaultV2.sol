// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// ArbiterVaultV2 — on-chain risk guard for the Arbiter trading agent.
// HSK Chain Horizon Hackathon, Track 1 (AI Agent Trading).
// Testnet only (HSK Chain testnet, chain 133).
//
// V2 adds DIRECT Uniswap V3 pool swaps (executeDirectSwap) alongside V1's
// router-based executeTrade. Why: on 2026-11-28 (Day 3) we verified on-chain
// that HSKSwap's testnet has NO standard SwapRouter02 — the contract at
// 0xa6914E66690c6794244B5f66a09eAEbf66254237 (the dominant swap sender in the
// testnet subgraph) has factory()/WETH9()/multicall but NO exactInputSingle
// (0x414bf389 absent from its bytecode; a fork-traced call reverts with
// ~225 gas and no subcalls). Its V2-style swapExactTokensForTokens routes
// through V2 pairs that do not exist on this testnet. Real swaps on this
// testnet go through HSKSwap's custom `trade` wrapper or directly against
// the V3 pools — so the Vault now talks to the pools directly, which is
// the standard permissionless V3 interaction, with the same caps enforced.
// The pool's swap callback (uniswapV3SwapCallback) verifies the caller is
// a genuine HSKSwap pool (factory.getPool == msg.sender) before paying.
//
// All V1 caps, accounting, pause/kill and ratchet rules are unchanged.
//
// The Vault holds the agent's trading funds (ERC-20 test tokens) and is the
// ONLY way the agent can trade: every swap goes through executeTrade(), which
// enforces hard caps before AND after the swap (atomic — a trade that would
// breach a cap reverts entirely, so no partial loss is ever taken).
//
// Caps, all enforced on-chain:
//   * maxTradeSize     — max amountIn (raw units) of any single trade
//   * dailyVolumeLimit — max total amountIn per UTC day (raw units)
//   * dailyLossLimit   — max net loss of the base token per UTC day
//                        (base spent minus base received, floored at 0)
//   * maxDrawdown      — max drop of the Vault's base-token balance below its
//                        all-time high-water mark
// LOSS DEFINITION (conservative, by design): base sold counts as "lost"
// until it is bought back — the Vault does not trust any price feed, so a
// sale is only exonerated when the base returns. A day of fair round-trip
// trading ends at zero loss; sustained selling at bad prices accumulates
// loss and trips the cap. Set dailyLossLimit >= maxTradeSize so a single
// max-size sale never breaches the limit on its own.
// Safety: pause() / unpause() (owner), kill() — an IRREVERSIBLE kill-switch.
// After kill(), no trade can ever execute again; only emergencyWithdraw()
// works, returning funds to the owner.
// Caps ratchet DOWN only: the owner (the agent) can tighten them at any time
// but can never loosen them. The agent cannot talk itself into bigger risk.
//
// Accounting is in the base token (e.g. WHSK on testnet). Trades that sell
// the base token add to daily spent; trades that buy it add to daily
// received. The drawdown is measured on the Vault's base-token balance.
// All amounts are raw token units; the owner sets caps in the base token's
// smallest unit (e.g. 0.01 WHSK = 1e16).

interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}

interface ISwapRouter {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 deadline;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(ExactInputSingleParams calldata params) external payable returns (uint256 amountOut);
}

interface IUniswapV3Pool {
    function swap(
        address recipient,
        bool zeroForOne,
        int256 amountSpecified,
        uint160 sqrtPriceLimitX96,
        bytes calldata data
    ) external returns (int256 amount0, int256 amount1);
    function token0() external view returns (address);
    function token1() external view returns (address);
    function fee() external view returns (uint24);
}

interface IUniswapV3Factory {
    function getPool(address tokenA, address tokenB, uint24 fee) external view returns (address pool);
}

contract ArbiterVaultV2 {
    // ------------------------------------------------------------------ state
    address public immutable owner;
    address public immutable baseToken;

    /// @notice HSKSwap V3 factory on HSK testnet (verified Day 3: every
    /// tracked pool reports this as its factory).
    address public constant HSKSwap_FACTORY = 0x2dC2c21D1049F786C535bF9d45F999dB5474f3A0;

    uint256 public maxTradeSize;
    uint256 public dailyVolumeLimit;
    uint256 public dailyLossLimit;
    uint256 public maxDrawdown;

    bool public paused;
    bool public killed;

    /// @notice All-time high of the Vault's base-token balance.
    uint256 public highWaterMark;

    struct DayStats {
        uint256 volume; // total amountIn (raw units, any token) this UTC day
        uint256 baseSpent; // base token sold this UTC day
        uint256 baseReceived; // base token bought this UTC day
    }

    mapping(uint256 => DayStats) public dayStats;

    // ----------------------------------------------------------------- events
    event TradeExecuted(
        address indexed router,
        address indexed tokenIn,
        address indexed tokenOut,
        uint256 amountIn,
        uint256 amountOut,
        uint256 day
    );
    event CapsUpdated(uint256 maxTradeSize, uint256 dailyVolumeLimit, uint256 dailyLossLimit, uint256 maxDrawdown);
    event Paused(address indexed by);
    event Unpaused(address indexed by);
    event Killed(address indexed by);
    event EmergencyWithdrawn(address indexed token, address indexed to, uint256 amount);
    event HighWaterMarkSynced(uint256 newMark);

    // ----------------------------------------------------------------- errors
    error NotOwner();
    error PausedVault();
    error KilledVault();
    error ZeroAmount();
    error TradeTooLarge(uint256 amountIn, uint256 maxTradeSize);
    error DailyVolumeExceeded(uint256 attempted, uint256 limit);
    error DailyLossExceeded(uint256 loss, uint256 limit);
    error DrawdownExceeded(uint256 drawdown, uint256 maxDrawdown);
    error CapsCanOnlyDecrease();
    error NotKilled();
    error SwapFailed();
    error InvalidPool();
    error InvalidSwapAmount();

    // -------------------------------------------------------------- modifiers
    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier live() {
        if (killed) revert KilledVault();
        if (paused) revert PausedVault();
        _;
    }

    // ------------------------------------------------------------- constructor
    constructor(
        address _owner,
        address _baseToken,
        uint256 _maxTradeSize,
        uint256 _dailyVolumeLimit,
        uint256 _dailyLossLimit,
        uint256 _maxDrawdown
    ) {
        require(_owner != address(0), "owner zero");
        require(_baseToken != address(0), "base token zero");
        owner = _owner;
        baseToken = _baseToken;
        maxTradeSize = _maxTradeSize;
        dailyVolumeLimit = _dailyVolumeLimit;
        dailyLossLimit = _dailyLossLimit;
        maxDrawdown = _maxDrawdown;
        emit CapsUpdated(_maxTradeSize, _dailyVolumeLimit, _dailyLossLimit, _maxDrawdown);
    }

    // ------------------------------------------------------------------ views
    function currentDay() public view returns (uint256) {
        return block.timestamp / 1 days;
    }

    function baseBalance() public view returns (uint256) {
        return IERC20(baseToken).balanceOf(address(this));
    }

    function currentDrawdown() public view returns (uint256) {
        uint256 bal = baseBalance();
        return bal >= highWaterMark ? 0 : highWaterMark - bal;
    }

    function dailyLoss(uint256 day) public view returns (uint256) {
        DayStats storage s = dayStats[day];
        return s.baseSpent > s.baseReceived ? s.baseSpent - s.baseReceived : 0;
    }

    // ---------------------------------------------------------------- trading
    /// @notice Execute one swap through a Uniswap V3-style router, enforcing
    /// all caps. Only the owner (the agent) may call. The router pulls
    /// `amountIn` of `tokenIn` from this Vault and sends `tokenOut` back here.
    function executeTrade(
        address router,
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 amountOutMinimum,
        uint24 fee,
        uint160 sqrtPriceLimitX96,
        uint256 deadline
    ) external onlyOwner live returns (uint256 amountOut) {
        if (amountIn == 0) revert ZeroAmount();
        if (amountIn > maxTradeSize) revert TradeTooLarge(amountIn, maxTradeSize);

        uint256 day = currentDay();
        DayStats storage s = dayStats[day];
        if (s.volume + amountIn > dailyVolumeLimit) {
            revert DailyVolumeExceeded(s.volume + amountIn, dailyVolumeLimit);
        }
        // Pre-trade drawdown gate: never start a trade already underwater.
        if (currentDrawdown() > maxDrawdown) {
            revert DrawdownExceeded(currentDrawdown(), maxDrawdown);
        }

        // Approve exactly amountIn, then swap. Recipient is this Vault.
        IERC20(tokenIn).approve(router, amountIn);
        try ISwapRouter(router).exactInputSingle(
            ISwapRouter.ExactInputSingleParams({
                tokenIn: tokenIn,
                tokenOut: tokenOut,
                fee: fee,
                recipient: address(this),
                deadline: deadline,
                amountIn: amountIn,
                amountOutMinimum: amountOutMinimum,
                sqrtPriceLimitX96: sqrtPriceLimitX96
            })
        ) returns (uint256 out) {
            amountOut = out;
        } catch {
            revert SwapFailed();
        }

        // Post-trade accounting (atomic: a breach reverts the whole trade).
        s.volume += amountIn;
        if (tokenIn == baseToken) s.baseSpent += amountIn;
        if (tokenOut == baseToken) s.baseReceived += amountOut;

        if (dailyLoss(day) > dailyLossLimit) {
            revert DailyLossExceeded(dailyLoss(day), dailyLossLimit);
        }
        if (currentDrawdown() > maxDrawdown) {
            revert DrawdownExceeded(currentDrawdown(), maxDrawdown);
        }
        _syncHighWaterMark();

        emit TradeExecuted(router, tokenIn, tokenOut, amountIn, amountOut, day);
    }

    /// @notice Execute a swap DIRECTLY against a Uniswap V3 pool (no router).
    /// Same caps as executeTrade. `amountSpecified` must be > 0 (exact-input
    /// only): the Vault sells `amountSpecified` of the input token and must
    /// receive at least `amountOutMinimum` of the output token. The pool
    /// pays the output to this Vault and calls back
    /// uniswapV3SwapCallback, which pays the input from the Vault's balance.
    /// `zeroForOne` = true sells token0 for token1, false sells token1 for
    /// token0. `sqrtPriceLimitX96` = 0 means "no limit" (substituted with
    /// the max/min ratio, as the standard router does).
    function executeDirectSwap(
        address pool,
        bool zeroForOne,
        int256 amountSpecified,
        uint160 sqrtPriceLimitX96,
        uint256 amountOutMinimum
    ) external onlyOwner live returns (uint256 amountOut) {
        if (amountSpecified <= 0) revert InvalidSwapAmount();
        uint256 amountIn = uint256(amountSpecified);
        if (amountIn > maxTradeSize) revert TradeTooLarge(amountIn, maxTradeSize);

        uint256 day = currentDay();
        _checkPreTrade(amountIn, day);

        (address tokenIn, address tokenOut, int256 amountOutDelta) =
            _doPoolSwap(pool, zeroForOne, amountSpecified, sqrtPriceLimitX96);
        if (amountOutDelta >= 0) revert SwapFailed();
        amountOut = uint256(-amountOutDelta);
        if (amountOut < amountOutMinimum) revert SwapFailed();

        _settleTrade(tokenIn, tokenOut, amountIn, amountOut, day);
        emit TradeExecuted(pool, tokenIn, tokenOut, amountIn, amountOut, day);
    }

    /// @notice Pre-trade cap gates shared by both swap paths.
    function _checkPreTrade(uint256 amountIn, uint256 day) internal view {
        DayStats storage s = dayStats[day];
        if (s.volume + amountIn > dailyVolumeLimit) {
            revert DailyVolumeExceeded(s.volume + amountIn, dailyVolumeLimit);
        }
        // Pre-trade drawdown gate: never start a trade already underwater.
        if (currentDrawdown() > maxDrawdown) {
            revert DrawdownExceeded(currentDrawdown(), maxDrawdown);
        }
    }

    /// @notice Post-trade accounting shared by both swap paths (atomic: a
    /// breach reverts the whole trade, so no partial loss is ever taken).
    function _settleTrade(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 amountOut,
        uint256 day
    ) internal {
        DayStats storage s = dayStats[day];
        s.volume += amountIn;
        if (tokenIn == baseToken) s.baseSpent += amountIn;
        if (tokenOut == baseToken) s.baseReceived += amountOut;

        if (dailyLoss(day) > dailyLossLimit) {
            revert DailyLossExceeded(dailyLoss(day), dailyLossLimit);
        }
        if (currentDrawdown() > maxDrawdown) {
            revert DrawdownExceeded(currentDrawdown(), maxDrawdown);
        }
        _syncHighWaterMark();
    }

    /// @notice Validate the pool and call its swap(). Returns the input /
    /// output tokens and the signed output delta (negative = received).
    function _doPoolSwap(
        address pool,
        bool zeroForOne,
        int256 amountSpecified,
        uint160 sqrtPriceLimitX96
    ) internal returns (address tokenIn, address tokenOut, int256 amountOutDelta) {
        IUniswapV3Pool poolContract = IUniswapV3Pool(pool);
        address token0 = poolContract.token0();
        address token1 = poolContract.token1();
        uint24 fee = poolContract.fee();
        if (IUniswapV3Factory(HSKSwap_FACTORY).getPool(token0, token1, fee) != pool) {
            revert InvalidPool();
        }
        tokenIn = zeroForOne ? token0 : token1;
        tokenOut = zeroForOne ? token1 : token0;

        if (sqrtPriceLimitX96 == 0) {
            sqrtPriceLimitX96 = zeroForOne
                ? 4295128740 // TickMath.MIN_SQRT_RATIO + 1
                : 1461446703485210103287273058052440963972; // TickMath.MAX_SQRT_RATIO - 1
        }

        (int256 amount0Delta, int256 amount1Delta) = poolContract.swap(
            address(this),
            zeroForOne,
            amountSpecified,
            sqrtPriceLimitX96,
            abi.encode(token0, token1, fee)
        );
        // Exact-input: the positive delta is what the Vault paid, the
        // negative delta (absolute value) is what it received.
        int256 amountInDelta = zeroForOne ? amount0Delta : amount1Delta;
        amountOutDelta = zeroForOne ? amount1Delta : amount0Delta;
        if (amountInDelta <= 0) revert SwapFailed();
    }

    /// @notice Uniswap V3 swap callback. Called by the pool during
    /// executeDirectSwap. Verifies the caller is a genuine HSKSwap pool
    /// (created by the HSKSwap factory for these tokens/fee) and pays the
    /// owed input tokens from the Vault's balance. Any other caller reverts.
    function uniswapV3SwapCallback(
        int256 amount0Delta,
        int256 amount1Delta,
        bytes calldata data
    ) external {
        (address token0, address token1, uint24 fee) = abi.decode(data, (address, address, uint24));
        if (IUniswapV3Factory(HSKSwap_FACTORY).getPool(token0, token1, fee) != msg.sender) {
            revert InvalidPool();
        }
        if (amount0Delta > 0) {
            IERC20(token0).transfer(msg.sender, uint256(amount0Delta));
        }
        if (amount1Delta > 0) {
            IERC20(token1).transfer(msg.sender, uint256(amount1Delta));
        }
    }

    /// @notice Ratchet the high-water mark up to the current base balance.
    /// Anyone may call; the mark can only ever go up.
    function syncHighWaterMark() external {
        _syncHighWaterMark();
    }

    function _syncHighWaterMark() internal {
        uint256 bal = baseBalance();
        if (bal > highWaterMark) {
            highWaterMark = bal;
            emit HighWaterMarkSynced(bal);
        }
    }

    // -------------------------------------------------------------- governance
    /// @notice Caps can only be tightened, never loosened. Each new cap must
    /// be <= the current one; passing the current value keeps it unchanged.
    function setCaps(
        uint256 _maxTradeSize,
        uint256 _dailyVolumeLimit,
        uint256 _dailyLossLimit,
        uint256 _maxDrawdown
    ) external onlyOwner {
        if (
            _maxTradeSize > maxTradeSize || _dailyVolumeLimit > dailyVolumeLimit || _dailyLossLimit > dailyLossLimit
                || _maxDrawdown > maxDrawdown
        ) revert CapsCanOnlyDecrease();
        maxTradeSize = _maxTradeSize;
        dailyVolumeLimit = _dailyVolumeLimit;
        dailyLossLimit = _dailyLossLimit;
        maxDrawdown = _maxDrawdown;
        emit CapsUpdated(_maxTradeSize, _dailyVolumeLimit, _dailyLossLimit, _maxDrawdown);
    }

    function pause() external onlyOwner {
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause() external onlyOwner {
        paused = false;
        emit Unpaused(msg.sender);
    }

    /// @notice Irreversible kill-switch. After this, no trade can ever run.
    function kill() external onlyOwner {
        killed = true;
        emit Killed(msg.sender);
    }

    /// @notice Only after kill(): return funds to the owner. Before kill this
    /// always reverts — funds are locked in by design.
    function emergencyWithdraw(address token, uint256 amount, address to) external onlyOwner {
        if (!killed) revert NotKilled();
        IERC20(token).transfer(to, amount);
        emit EmergencyWithdrawn(token, to, amount);
    }
}
