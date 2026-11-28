// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// ArbiterVault — on-chain risk guard for the Arbiter trading agent.
// HSK Chain Horizon Hackathon, Track 1 (AI Agent Trading).
// Testnet only (HSK Chain testnet, chain 133).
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

contract ArbiterVault {
    // ------------------------------------------------------------------ state
    address public immutable owner;
    address public immutable baseToken;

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
