// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

interface ITradeTracker {
    function recordTrade(address playerAddress, uint256 tokenAmount, bool isBuy) external;
}

contract LocalStarExchange is Ownable, ReentrancyGuard {
    IERC20 public immutable shardToken;
    ITradeTracker public game;
    address payable public treasury;

    uint256 public buyRatePerEth;
    uint256 public sellRatePerEth;

    uint256 public buyFeeWei;
    uint256 public sellFeeBps;

    event Bought(address indexed user, uint256 paidWei, uint256 receivedTokens, uint256 feeWei);
    event Sold(address indexed user, uint256 soldTokens, uint256 receivedWei, uint256 feeWei);
    event RatesUpdated(uint256 buyRatePerEth, uint256 sellRatePerEth);
    event FeesUpdated(uint256 buyFeeWei, uint256 sellFeeBps);
    event TreasuryUpdated(address indexed treasury);
    event GameUpdated(address indexed game);
    event LiquidityWithdrawn(address indexed to, uint256 ethAmount, uint256 tokenAmount);

    constructor(
        address tokenAddress,
        address gameAddress,
        address payable treasuryAddress,
        address initialOwner,
        uint256 initialBuyRatePerEth,
        uint256 initialSellRatePerEth,
        uint256 initialBuyFeeWei,
        uint256 initialSellFeeBps
    ) Ownable(initialOwner) {
        require(tokenAddress != address(0), "Exchange: token zero");
        require(treasuryAddress != address(0), "Exchange: treasury zero");
        require(initialBuyRatePerEth > initialSellRatePerEth, "Exchange: spread missing");
        require(initialSellRatePerEth > 0, "Exchange: sell rate zero");
        require(initialSellFeeBps <= 1500, "Exchange: fee too high");

        shardToken = IERC20(tokenAddress);
        game = ITradeTracker(gameAddress);
        treasury = treasuryAddress;
        buyRatePerEth = initialBuyRatePerEth;
        sellRatePerEth = initialSellRatePerEth;
        buyFeeWei = initialBuyFeeWei;
        sellFeeBps = initialSellFeeBps;
    }

    receive() external payable {}

    function setRates(uint256 newBuyRatePerEth, uint256 newSellRatePerEth) external onlyOwner {
        require(newBuyRatePerEth > newSellRatePerEth, "Exchange: spread missing");
        require(newSellRatePerEth > 0, "Exchange: sell rate zero");
        buyRatePerEth = newBuyRatePerEth;
        sellRatePerEth = newSellRatePerEth;
        emit RatesUpdated(newBuyRatePerEth, newSellRatePerEth);
    }

    function setFees(uint256 newBuyFeeWei, uint256 newSellFeeBps) external onlyOwner {
        require(newSellFeeBps <= 1500, "Exchange: fee too high");
        buyFeeWei = newBuyFeeWei;
        sellFeeBps = newSellFeeBps;
        emit FeesUpdated(newBuyFeeWei, newSellFeeBps);
    }

    function setTreasury(address payable newTreasury) external onlyOwner {
        require(newTreasury != address(0), "Exchange: treasury zero");
        treasury = newTreasury;
        emit TreasuryUpdated(newTreasury);
    }

    function setGame(address newGame) external onlyOwner {
        game = ITradeTracker(newGame);
        emit GameUpdated(newGame);
    }

    function buyShards(uint256 minTokensOut) external payable nonReentrant returns (uint256 tokensOut) {
        require(msg.value > buyFeeWei, "Exchange: value too low");
        uint256 tradeValue = msg.value - buyFeeWei;
        tokensOut = (tradeValue * buyRatePerEth) / 1 ether;
        require(tokensOut > 0, "Exchange: zero output");
        require(tokensOut >= minTokensOut, "Exchange: slippage");
        require(shardToken.balanceOf(address(this)) >= tokensOut, "Exchange: token liquidity low");

        _forwardFee(buyFeeWei);
        require(shardToken.transfer(msg.sender, tokensOut), "Exchange: token transfer failed");

        if (address(game) != address(0)) {
            game.recordTrade(msg.sender, tokensOut, true);
        }

        emit Bought(msg.sender, msg.value, tokensOut, buyFeeWei);
    }

    function sellShards(uint256 tokenAmount, uint256 minEthOutWei) external nonReentrant returns (uint256 ethOutWei) {
        require(tokenAmount > 0, "Exchange: amount zero");

        uint256 grossEthOut = (tokenAmount * 1 ether) / sellRatePerEth;
        require(grossEthOut > 0, "Exchange: zero output");
        uint256 feeWei = (grossEthOut * sellFeeBps) / 10000;
        ethOutWei = grossEthOut - feeWei;
        require(ethOutWei >= minEthOutWei, "Exchange: slippage");
        require(address(this).balance >= grossEthOut, "Exchange: eth liquidity low");

        require(shardToken.transferFrom(msg.sender, address(this), tokenAmount), "Exchange: transferFrom failed");
        if (feeWei > 0) {
            _forwardFee(feeWei);
        }
        _safeTransferEth(payable(msg.sender), ethOutWei);

        if (address(game) != address(0)) {
            game.recordTrade(msg.sender, tokenAmount, false);
        }

        emit Sold(msg.sender, tokenAmount, ethOutWei, feeWei);
    }

    function withdrawLiquidity(address payable to, uint256 ethAmount, uint256 tokenAmount) external onlyOwner {
        require(to != address(0), "Exchange: to zero");
        if (ethAmount > 0) {
            _safeTransferEth(to, ethAmount);
        }
        if (tokenAmount > 0) {
            require(shardToken.transfer(to, tokenAmount), "Exchange: token transfer failed");
        }
        emit LiquidityWithdrawn(to, ethAmount, tokenAmount);
    }

    function _forwardFee(uint256 feeWei) internal {
        if (feeWei == 0) {
            return;
        }
        _safeTransferEth(treasury, feeWei);
    }

    function _safeTransferEth(address payable to, uint256 amount) internal {
        (bool ok, ) = to.call{value: amount}("");
        require(ok, "Exchange: eth transfer failed");
    }
}
