const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const { ethers, artifacts } = hre;
  const [deployer, treasury] = await ethers.getSigners();

  console.log("Deploying from:", deployer.address);
  console.log("Treasury:", treasury.address);

  const initialSupply = ethers.parseUnits("100000000", 18);
  const exchangeTokenLiquidity = ethers.parseUnits("25000000", 18);

  const Token = await ethers.getContractFactory("CosmicShardToken");
  const token = await Token.deploy(initialSupply, deployer.address);
  await token.waitForDeployment();
  console.log("CosmicShardToken:", token.target);

  const Game = await ethers.getContractFactory("NebulaHarvestGame");
  const game = await Game.deploy(token.target, treasury.address, deployer.address);
  await game.waitForDeployment();
  console.log("NebulaHarvestGame:", game.target);

  const Exchange = await ethers.getContractFactory("LocalStarExchange");
  const exchange = await Exchange.deploy(
    token.target,
    game.target,
    treasury.address,
    deployer.address,
    ethers.parseUnits("900", 18),
    ethers.parseUnits("820", 18),
    ethers.parseEther("0.0002"),
    180
  );
  await exchange.waitForDeployment();
  console.log("LocalStarExchange:", exchange.target);

  await (await token.setMinter(game.target, true)).wait();
  await (await game.setExchange(exchange.target)).wait();
  await (await token.transfer(exchange.target, exchangeTokenLiquidity)).wait();

  await (
    await deployer.sendTransaction({
      to: exchange.target,
      value: ethers.parseEther("150")
    })
  ).wait();

  await (await game.addQuest("First Orbit", 0, 3, ethers.parseUnits("60", 18), true)).wait();
  await (
    await game.addQuest("Dust Magnet", 1, ethers.parseUnits("350", 18), ethers.parseUnits("100", 18), true)
  ).wait();
  await (
    await game.addQuest("Market Scout", 2, ethers.parseUnits("500", 18), ethers.parseUnits("120", 18), true)
  ).wait();
  await (
    await game.addQuest("Liquidity Diver", 3, ethers.parseUnits("300", 18), ethers.parseUnits("140", 18), true)
  ).wait();
  await (await game.addQuest("Streak Chaser", 4, 3, ethers.parseUnits("180", 18), true)).wait();

  const tokenArtifact = await artifacts.readArtifact("CosmicShardToken");
  const gameArtifact = await artifacts.readArtifact("NebulaHarvestGame");
  const exchangeArtifact = await artifacts.readArtifact("LocalStarExchange");

  const frontendConfigPath = path.join(__dirname, "..", "frontend", "config");
  fs.mkdirSync(frontendConfigPath, { recursive: true });

  const payload = {
    chainId: 31337,
    currencySymbol: "ETH",
    tokenSymbol: "SHARD",
    token: {
      address: token.target,
      abi: tokenArtifact.abi
    },
    game: {
      address: game.target,
      abi: gameArtifact.abi
    },
    exchange: {
      address: exchange.target,
      abi: exchangeArtifact.abi
    }
  };

  const outputPath = path.join(frontendConfigPath, "contracts.json");
  fs.writeFileSync(outputPath, JSON.stringify(payload, null, 2));
  console.log("Frontend config generated:", outputPath);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
