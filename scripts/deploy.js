const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

function normalizeWordAnswer(answer) {
  return answer.toLowerCase().trim().replace(/\s+/g, " ").replace(/^to\s+/, "");
}

function toAnswerHash(ethers, answer) {
  return ethers.keccak256(ethers.toUtf8Bytes(normalizeWordAnswer(answer)));
}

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

  const wordPack = [
    { promptUz: "salom", answers: ["hello", "hi"], level: 1, reward: "14" },
    { promptUz: "xayr", answers: ["goodbye", "bye"], level: 1, reward: "14" },
    { promptUz: "rahmat", answers: ["thank you", "thanks"], level: 1, reward: "14" },
    { promptUz: "iltimos", answers: ["please"], level: 1, reward: "13" },
    { promptUz: "kitob", answers: ["book"], level: 1, reward: "12" },
    { promptUz: "stul", answers: ["chair"], level: 1, reward: "12" },
    { promptUz: "eshik", answers: ["door"], level: 1, reward: "12" },
    { promptUz: "suv", answers: ["water"], level: 1, reward: "12" },
    { promptUz: "oila", answers: ["family"], level: 1, reward: "13" },
    { promptUz: "do'st", answers: ["friend"], level: 1, reward: "13" },
    { promptUz: "mushuk", answers: ["cat"], level: 1, reward: "12" },
    { promptUz: "it", answers: ["dog"], level: 1, reward: "12" },
    { promptUz: "muammo", answers: ["problem", "issue"], level: 2, reward: "18" },
    { promptUz: "yechim", answers: ["solution"], level: 2, reward: "18" },
    { promptUz: "kelajak", answers: ["future"], level: 2, reward: "18" },
    { promptUz: "uchrashuv", answers: ["meeting"], level: 2, reward: "18" },
    { promptUz: "loyiha", answers: ["project"], level: 2, reward: "18" },
    { promptUz: "imkoniyat", answers: ["opportunity", "chance"], level: 2, reward: "20" },
    { promptUz: "qaror", answers: ["decision"], level: 2, reward: "18" },
    { promptUz: "natija", answers: ["result", "outcome"], level: 2, reward: "20" },
    { promptUz: "qiziqarli", answers: ["interesting"], level: 2, reward: "19" },
    { promptUz: "mustaqil", answers: ["independent"], level: 2, reward: "19" },
    { promptUz: "madaniyat", answers: ["culture"], level: 2, reward: "18" },
    { promptUz: "jamiyat", answers: ["society"], level: 2, reward: "18" }
  ];

  for (const item of wordPack) {
    const hashes = [...new Set(item.answers.map((answer) => toAnswerHash(ethers, answer)))];
    await (
      await game.addWordChallenge(
        item.promptUz,
        hashes,
        ethers.parseUnits(item.reward, 18),
        item.level,
        true
      )
    ).wait();
  }

  await (await game.addQuest("Lexicon Sprinter", 5, 5, ethers.parseUnits("220", 18), true)).wait();
  await (await game.addQuest("Word Grinder", 6, 12, ethers.parseUnits("260", 18), true)).wait();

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
