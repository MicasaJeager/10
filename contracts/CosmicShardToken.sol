// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract CosmicShardToken is ERC20, ERC20Burnable, Ownable {
    mapping(address => bool) public minters;

    event MinterUpdated(address indexed account, bool allowed);

    constructor(uint256 initialSupply, address initialOwner)
        ERC20("Cosmic Shard", "SHARD")
        Ownable(initialOwner)
    {
        _mint(initialOwner, initialSupply);
    }

    function setMinter(address account, bool allowed) external onlyOwner {
        minters[account] = allowed;
        emit MinterUpdated(account, allowed);
    }

    function mint(address to, uint256 amount) external {
        require(minters[msg.sender], "Token: not minter");
        _mint(to, amount);
    }
}
