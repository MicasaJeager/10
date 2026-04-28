const { expect } = require("chai");
const { ethers } = require("hardhat");

function normalizeWordAnswer(answer) {
  return answer.toLowerCase().trim().replace(/\s+/g, " ").replace(/^to\s+/, "");
}

function wordHash(answer) {
  return ethers.keccak256(ethers.toUtf8Bytes(normalizeWordAnswer(answer)));
}

describe("Mirage Bazaar flow", function () {
  async function deployStack() {
    const [owner, treasury, player] = await ethers.getSigners();

    const Token = await ethers.getContractFactory("CosmicShardToken");
    const token = await Token.deploy(ethers.parseUnits("100000000", 18), owner.address);
    await token.waitForDeployment();

    const Game = await ethers.getContractFactory("NebulaHarvestGame");
    const game = await Game.deploy(token.target, treasury.address, owner.address);
    await game.waitForDeployment();

    const Exchange = await ethers.getContractFactory("LocalStarExchange");
    const exchange = await Exchange.deploy(
      token.target,
      game.target,
      treasury.address,
      owner.address,
      ethers.parseUnits("900", 18),
      ethers.parseUnits("820", 18),
      ethers.parseEther("0.0002"),
      180
    );
    await exchange.waitForDeployment();

    await (await token.setMinter(game.target, true)).wait();
    await (await game.setExchange(exchange.target)).wait();

    await (await token.transfer(exchange.target, ethers.parseUnits("25000000", 18))).wait();
    await (
      await owner.sendTransaction({
        to: exchange.target,
        value: ethers.parseEther("100")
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
      await game.addWordChallenge(
        "salom",
        [wordHash("hello"), wordHash("hi")],
        ethers.parseUnits("15", 18),
        1,
        true
      )
    ).wait();

    return { owner, treasury, player, token, game, exchange };
  }

  it("harvest mints tokens and forwards fee", async function () {
    const { treasury, player, token, game } = await deployStack();

    const fee = await game.actionFeeWei();
    const beforeTreasury = await ethers.provider.getBalance(treasury.address);

    await expect(game.connect(player).harvest({ value: fee })).to.emit(game, "Harvested");

    const afterTreasury = await ethers.provider.getBalance(treasury.address);
    const playerBalance = await token.balanceOf(player.address);
    const snap = await game.playerSnapshot(player.address);

    expect(afterTreasury - beforeTreasury).to.equal(fee);
    expect(playerBalance).to.be.gt(0n);
    expect(snap[0]).to.equal(1n);
  });

  it("buy and sell updates trade metrics", async function () {
    const { player, token, game, exchange } = await deployStack();

    await expect(
      exchange.connect(player).buyShards(0, { value: ethers.parseEther("1") })
    ).to.emit(exchange, "Bought");

    const boughtSnapshot = await game.playerSnapshot(player.address);
    expect(boughtSnapshot[2]).to.be.gt(0n);

    const playerTokens = await token.balanceOf(player.address);
    const amountToSell = playerTokens / 2n;
    await (await token.connect(player).approve(exchange.target, amountToSell)).wait();

    await expect(exchange.connect(player).sellShards(amountToSell, 0)).to.emit(exchange, "Sold");

    const soldSnapshot = await game.playerSnapshot(player.address);
    expect(soldSnapshot[3]).to.equal(amountToSell);
  });

  it("quest claim works after meeting target", async function () {
    const { player, token, game, exchange } = await deployStack();

    await (await exchange.connect(player).buyShards(0, { value: ethers.parseEther("1") })).wait();

    const claimFee = await game.questClaimFeeWei();
    await expect(game.connect(player).claimQuest(2, { value: claimFee })).to.emit(game, "QuestClaimed");

    const questState = await game.getQuest(2, player.address);
    expect(questState[5]).to.equal(true);
    expect(await token.balanceOf(player.address)).to.be.gt(ethers.parseUnits("900", 18));

    await expect(game.connect(player).claimQuest(2, { value: claimFee })).to.be.revertedWith(
      "Game: already claimed"
    );
  });

  it("word challenge pays reward on correct answer and tracks progress", async function () {
    const { treasury, player, token, game } = await deployStack();
    const wordFee = await game.wordAnswerFeeWei();

    const beforeTreasury = await ethers.provider.getBalance(treasury.address);
    await expect(game.connect(player).submitWordAnswer(0, "hello", { value: wordFee })).to.emit(
      game,
      "WordAnswered"
    );

    const progress = await game.getWordProgress(player.address);
    const afterTreasury = await ethers.provider.getBalance(treasury.address);

    expect(afterTreasury - beforeTreasury).to.equal(wordFee);
    expect(progress[0]).to.equal(1n);
    expect(progress[1]).to.equal(1n);
    expect(await token.balanceOf(player.address)).to.equal(ethers.parseUnits("15", 18));
  });
});
