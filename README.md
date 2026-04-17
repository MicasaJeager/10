# Mirage Bazaar (Localhost Web3 Game)

`Mirage Bazaar` is a unique local Web3 game where players:

- harvest `SHARD` tokens,
- pay in-game action fees,
- trade SHARD on a localhost exchange,
- complete quests and claim rewards.

The project is designed for local demo on Hardhat (`chainId 31337`).

## Features

- `CosmicShardToken` (`ERC20`) with controlled minting.
- `NebulaHarvestGame`:
  - randomized harvest rewards,
  - cooldown and streak bonus,
  - on-chain quest system,
  - in-game fee forwarding to treasury.
- `LocalStarExchange`:
  - buy/sell SHARD with ETH,
  - spread and fees,
  - local liquidity pool.
- Custom frontend:
  - built-in local test wallet,
  - optional MetaMask test wallet (Hardhat private key bilan),
  - live stats dashboard,
  - quest progress/claim,
  - exchange panel and activity feed.

## Quick Start

1. Install dependencies:

```bash
npm install
```

2. Start local blockchain (terminal 1):

```bash
npm run node
```

3. Deploy contracts (terminal 2):

```bash
npm run deploy:local
```

This generates `frontend/config/contracts.json`.

4. Run frontend (terminal 3):

```bash
npm run frontend
```

Open: `http://localhost:5173`

Then choose one mode:

- `Start Internal Test`:
  uses built-in Hardhat test account (no external wallet needed).
- `Connect MetaMask Test`:
  uses MetaMask on localhost test chain.

## MetaMask Test Setup (optional)

1. Open MetaMask and import one private key from `npm run node` output.
2. Network:
   - RPC URL: `http://127.0.0.1:8545`
   - Chain ID: `31337`
   - Symbol: `ETH`
3. In app click `Connect MetaMask Test`.

## Tests

```bash
npm test
```

## Main Files

- `contracts/CosmicShardToken.sol`
- `contracts/NebulaHarvestGame.sol`
- `contracts/LocalStarExchange.sol`
- `scripts/deploy.js`
- `test/gameFlow.js`
- `frontend/index.html`
- `frontend/styles.css`
- `frontend/app.js`
