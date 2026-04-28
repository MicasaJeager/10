// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IShardMintable {
    function mint(address to, uint256 amount) external;
}

contract NebulaHarvestGame is Ownable, ReentrancyGuard {
    enum Metric {
        HarvestCount,
        TotalCollected,
        BuyVolume,
        SellVolume,
        Streak,
        WordCorrectCount,
        WordAttemptCount
    }

    struct Quest {
        string name;
        Metric metric;
        uint256 target;
        uint256 reward;
        bool active;
    }

    struct PlayerData {
        uint256 harvestCount;
        uint256 totalCollected;
        uint256 boughtVolume;
        uint256 soldVolume;
        uint256 streak;
        uint256 lastHarvestDay;
        uint256 lastHarvestAt;
    }

    struct WordChallenge {
        string promptUz;
        uint256 reward;
        bool active;
        uint8 level;
        bytes32[] answerHashes;
    }

    IShardMintable public immutable shardToken;

    address payable public treasury;
    address public exchange;

    uint256 public actionFeeWei = 150000000000000;
    uint256 public questClaimFeeWei = 50000000000000;
    uint256 public harvestCooldown = 30;
    uint256 public wordAnswerFeeWei = 50000000000000;
    uint256 public wordCooldown = 8;

    uint256 public baseReward = 8 ether;
    uint256 public variableRewardCap = 17 ether;
    uint256 public streakBonusStep = 2 ether;
    uint256 public maxStreakBonusSteps = 7;

    Quest[] private quests;
    WordChallenge[] private wordChallenges;
    mapping(address => PlayerData) private players;
    mapping(address => mapping(uint256 => bool)) public questClaimed;
    mapping(address => uint256) public wordAttempts;
    mapping(address => uint256) public wordCorrect;
    mapping(address => uint256) public lastWordAnswerAt;

    event Harvested(
        address indexed player,
        uint256 reward,
        uint256 streak,
        uint256 harvestCount,
        uint256 paidFee
    );
    event QuestAdded(uint256 indexed questId, string name, Metric metric, uint256 target, uint256 reward);
    event QuestUpdated(uint256 indexed questId, bool active, uint256 target, uint256 reward);
    event QuestClaimed(address indexed player, uint256 indexed questId, uint256 reward, uint256 paidFee);
    event TradeRecorded(address indexed player, uint256 amount, bool isBuy);
    event EconomyUpdated(
        uint256 actionFeeWei,
        uint256 questClaimFeeWei,
        uint256 harvestCooldown,
        uint256 baseReward,
        uint256 variableRewardCap,
        uint256 streakBonusStep,
        uint256 maxStreakBonusSteps
    );
    event WordEconomyUpdated(uint256 wordAnswerFeeWei, uint256 wordCooldown);
    event TreasuryUpdated(address indexed treasury);
    event ExchangeUpdated(address indexed exchange);
    event WordChallengeAdded(
        uint256 indexed challengeId,
        string promptUz,
        uint8 level,
        uint256 reward,
        bool active,
        uint256 answersCount
    );
    event WordChallengeUpdated(
        uint256 indexed challengeId,
        string promptUz,
        uint8 level,
        uint256 reward,
        bool active,
        uint256 answersCount
    );
    event WordAnswered(
        address indexed player,
        uint256 indexed challengeId,
        bool correct,
        uint256 reward,
        uint256 paidFee
    );

    modifier onlyExchange() {
        require(msg.sender == exchange, "Game: only exchange");
        _;
    }

    constructor(address tokenAddress, address payable treasuryAddress, address initialOwner)
        Ownable(initialOwner)
    {
        require(tokenAddress != address(0), "Game: token zero");
        require(treasuryAddress != address(0), "Game: treasury zero");
        shardToken = IShardMintable(tokenAddress);
        treasury = treasuryAddress;
    }

    function setExchange(address exchangeAddress) external onlyOwner {
        require(exchangeAddress != address(0), "Game: exchange zero");
        exchange = exchangeAddress;
        emit ExchangeUpdated(exchangeAddress);
    }

    function setTreasury(address payable treasuryAddress) external onlyOwner {
        require(treasuryAddress != address(0), "Game: treasury zero");
        treasury = treasuryAddress;
        emit TreasuryUpdated(treasuryAddress);
    }

    function setEconomy(
        uint256 newActionFeeWei,
        uint256 newQuestClaimFeeWei,
        uint256 newHarvestCooldown,
        uint256 newBaseReward,
        uint256 newVariableRewardCap,
        uint256 newStreakBonusStep,
        uint256 newMaxStreakBonusSteps
    ) external onlyOwner {
        require(newVariableRewardCap > 0, "Game: variable cap zero");
        require(newHarvestCooldown > 0, "Game: cooldown zero");
        actionFeeWei = newActionFeeWei;
        questClaimFeeWei = newQuestClaimFeeWei;
        harvestCooldown = newHarvestCooldown;
        baseReward = newBaseReward;
        variableRewardCap = newVariableRewardCap;
        streakBonusStep = newStreakBonusStep;
        maxStreakBonusSteps = newMaxStreakBonusSteps;

        emit EconomyUpdated(
            newActionFeeWei,
            newQuestClaimFeeWei,
            newHarvestCooldown,
            newBaseReward,
            newVariableRewardCap,
            newStreakBonusStep,
            newMaxStreakBonusSteps
        );
    }

    function setWordEconomy(uint256 newWordAnswerFeeWei, uint256 newWordCooldown) external onlyOwner {
        require(newWordCooldown > 0, "Game: word cooldown zero");
        wordAnswerFeeWei = newWordAnswerFeeWei;
        wordCooldown = newWordCooldown;
        emit WordEconomyUpdated(newWordAnswerFeeWei, newWordCooldown);
    }

    function addQuest(string calldata name, Metric metric, uint256 target, uint256 reward, bool active)
        external
        onlyOwner
    {
        require(bytes(name).length >= 3, "Game: short quest name");
        require(target > 0, "Game: target zero");
        require(reward > 0, "Game: reward zero");
        quests.push(Quest({name: name, metric: metric, target: target, reward: reward, active: active}));
        emit QuestAdded(quests.length - 1, name, metric, target, reward);
    }

    function setQuest(
        uint256 questId,
        bool active,
        uint256 target,
        uint256 reward
    ) external onlyOwner {
        require(questId < quests.length, "Game: quest missing");
        require(target > 0, "Game: target zero");
        require(reward > 0, "Game: reward zero");
        Quest storage quest = quests[questId];
        quest.active = active;
        quest.target = target;
        quest.reward = reward;
        emit QuestUpdated(questId, active, target, reward);
    }

    function questCount() external view returns (uint256) {
        return quests.length;
    }

    function addWordChallenge(
        string calldata promptUz,
        bytes32[] calldata answerHashes,
        uint256 reward,
        uint8 level,
        bool active
    ) external onlyOwner {
        require(bytes(promptUz).length >= 2, "Game: short prompt");
        require(reward > 0, "Game: word reward zero");
        require(level == 1 || level == 2, "Game: word level invalid");
        require(answerHashes.length > 0, "Game: answer missing");
        require(answerHashes.length <= 6, "Game: too many answers");

        wordChallenges.push();
        uint256 challengeId = wordChallenges.length - 1;
        WordChallenge storage challenge = wordChallenges[challengeId];
        challenge.promptUz = promptUz;
        challenge.reward = reward;
        challenge.active = active;
        challenge.level = level;

        for (uint256 i = 0; i < answerHashes.length; i++) {
            require(answerHashes[i] != bytes32(0), "Game: answer hash zero");
            challenge.answerHashes.push(answerHashes[i]);
        }

        emit WordChallengeAdded(
            challengeId,
            promptUz,
            level,
            reward,
            active,
            challenge.answerHashes.length
        );
    }

    function setWordChallenge(
        uint256 challengeId,
        string calldata promptUz,
        bytes32[] calldata answerHashes,
        uint256 reward,
        uint8 level,
        bool active
    ) external onlyOwner {
        require(challengeId < wordChallenges.length, "Game: word missing");
        require(bytes(promptUz).length >= 2, "Game: short prompt");
        require(reward > 0, "Game: word reward zero");
        require(level == 1 || level == 2, "Game: word level invalid");
        require(answerHashes.length > 0, "Game: answer missing");
        require(answerHashes.length <= 6, "Game: too many answers");

        WordChallenge storage challenge = wordChallenges[challengeId];
        challenge.promptUz = promptUz;
        challenge.reward = reward;
        challenge.active = active;
        challenge.level = level;
        delete challenge.answerHashes;

        for (uint256 i = 0; i < answerHashes.length; i++) {
            require(answerHashes[i] != bytes32(0), "Game: answer hash zero");
            challenge.answerHashes.push(answerHashes[i]);
        }

        emit WordChallengeUpdated(
            challengeId,
            promptUz,
            level,
            reward,
            active,
            challenge.answerHashes.length
        );
    }

    function wordChallengeCount() external view returns (uint256) {
        return wordChallenges.length;
    }

    function getWordChallenge(uint256 challengeId)
        external
        view
        returns (
            string memory promptUz,
            uint256 reward,
            bool active,
            uint8 level,
            uint256 answersCount
        )
    {
        require(challengeId < wordChallenges.length, "Game: word missing");
        WordChallenge storage challenge = wordChallenges[challengeId];
        promptUz = challenge.promptUz;
        reward = challenge.reward;
        active = challenge.active;
        level = challenge.level;
        answersCount = challenge.answerHashes.length;
    }

    function getWordProgress(address playerAddress)
        external
        view
        returns (
            uint256 attempts,
            uint256 correct,
            uint256 lastAnswerAt,
            uint256 nextAnswerAt
        )
    {
        attempts = wordAttempts[playerAddress];
        correct = wordCorrect[playerAddress];
        lastAnswerAt = lastWordAnswerAt[playerAddress];
        nextAnswerAt = lastAnswerAt + wordCooldown;
    }

    function submitWordAnswer(uint256 challengeId, string calldata normalizedAnswer)
        external
        payable
        nonReentrant
        returns (bool isCorrect, uint256 reward)
    {
        require(challengeId < wordChallenges.length, "Game: word missing");
        require(msg.value >= wordAnswerFeeWei, "Game: word fee too low");
        require(bytes(normalizedAnswer).length > 0, "Game: answer empty");
        require(bytes(normalizedAnswer).length <= 32, "Game: answer too long");
        require(
            block.timestamp >= lastWordAnswerAt[msg.sender] + wordCooldown,
            "Game: word cooldown not finished"
        );

        WordChallenge storage challenge = wordChallenges[challengeId];
        require(challenge.active, "Game: word inactive");

        wordAttempts[msg.sender] += 1;
        lastWordAnswerAt[msg.sender] = block.timestamp;

        bytes32 answerHash = keccak256(abi.encodePacked(normalizedAnswer));
        isCorrect = _isWordAnswerCorrect(challenge, answerHash);
        if (isCorrect) {
            reward = challenge.reward;
            wordCorrect[msg.sender] += 1;
            shardToken.mint(msg.sender, reward);
        }

        _forwardFee(msg.value);
        emit WordAnswered(msg.sender, challengeId, isCorrect, reward, msg.value);
    }

    function harvest() external payable nonReentrant returns (uint256 reward) {
        require(msg.value >= actionFeeWei, "Game: fee too low");
        PlayerData storage player = players[msg.sender];
        require(
            block.timestamp >= player.lastHarvestAt + harvestCooldown,
            "Game: cooldown not finished"
        );

        uint256 currentDay = block.timestamp / 1 days;
        if (player.lastHarvestDay == 0) {
            player.streak = 1;
        } else if (currentDay == player.lastHarvestDay + 1) {
            player.streak += 1;
        } else if (currentDay > player.lastHarvestDay + 1) {
            player.streak = 1;
        }

        uint256 variablePart = uint256(
            keccak256(
                abi.encodePacked(
                    block.prevrandao,
                    block.timestamp,
                    msg.sender,
                    player.harvestCount,
                    blockhash(block.number - 1)
                )
            )
        ) % (variableRewardCap + 1);

        uint256 streakSteps = player.streak;
        if (streakSteps > maxStreakBonusSteps) {
            streakSteps = maxStreakBonusSteps;
        }

        reward = baseReward + variablePart + (streakSteps * streakBonusStep);

        player.harvestCount += 1;
        player.totalCollected += reward;
        player.lastHarvestAt = block.timestamp;
        player.lastHarvestDay = currentDay;

        shardToken.mint(msg.sender, reward);
        _forwardFee(msg.value);

        emit Harvested(msg.sender, reward, player.streak, player.harvestCount, msg.value);
    }

    function claimQuest(uint256 questId) external payable nonReentrant {
        require(questId < quests.length, "Game: quest missing");
        require(msg.value >= questClaimFeeWei, "Game: claim fee too low");

        Quest memory quest = quests[questId];
        require(quest.active, "Game: quest inactive");
        require(!questClaimed[msg.sender][questId], "Game: already claimed");

        uint256 progress = _metricValue(msg.sender, quest.metric);
        require(progress >= quest.target, "Game: target not reached");

        questClaimed[msg.sender][questId] = true;
        shardToken.mint(msg.sender, quest.reward);
        _forwardFee(msg.value);

        emit QuestClaimed(msg.sender, questId, quest.reward, msg.value);
    }

    function recordTrade(address playerAddress, uint256 tokenAmount, bool isBuy) external onlyExchange {
        PlayerData storage player = players[playerAddress];
        if (isBuy) {
            player.boughtVolume += tokenAmount;
        } else {
            player.soldVolume += tokenAmount;
        }
        emit TradeRecorded(playerAddress, tokenAmount, isBuy);
    }

    function getQuest(uint256 questId, address playerAddress)
        external
        view
        returns (
            string memory name,
            uint8 metric,
            uint256 target,
            uint256 reward,
            bool active,
            bool claimed,
            uint256 progress
        )
    {
        require(questId < quests.length, "Game: quest missing");
        Quest memory quest = quests[questId];
        name = quest.name;
        metric = uint8(quest.metric);
        target = quest.target;
        reward = quest.reward;
        active = quest.active;
        claimed = questClaimed[playerAddress][questId];
        progress = _metricValue(playerAddress, quest.metric);
    }

    function playerSnapshot(address playerAddress)
        external
        view
        returns (
            uint256 harvestCount,
            uint256 totalCollected,
            uint256 boughtVolume,
            uint256 soldVolume,
            uint256 streak,
            uint256 lastHarvestAt,
            uint256 nextHarvestAt
        )
    {
        PlayerData memory player = players[playerAddress];
        harvestCount = player.harvestCount;
        totalCollected = player.totalCollected;
        boughtVolume = player.boughtVolume;
        soldVolume = player.soldVolume;
        streak = player.streak;
        lastHarvestAt = player.lastHarvestAt;
        nextHarvestAt = player.lastHarvestAt + harvestCooldown;
    }

    function _metricValue(address playerAddress, Metric metric) internal view returns (uint256) {
        PlayerData memory player = players[playerAddress];
        if (metric == Metric.HarvestCount) {
            return player.harvestCount;
        }
        if (metric == Metric.TotalCollected) {
            return player.totalCollected;
        }
        if (metric == Metric.BuyVolume) {
            return player.boughtVolume;
        }
        if (metric == Metric.SellVolume) {
            return player.soldVolume;
        }
        if (metric == Metric.WordCorrectCount) {
            return wordCorrect[playerAddress];
        }
        if (metric == Metric.WordAttemptCount) {
            return wordAttempts[playerAddress];
        }
        return player.streak;
    }

    function _isWordAnswerCorrect(WordChallenge storage challenge, bytes32 answerHash)
        internal
        view
        returns (bool)
    {
        for (uint256 i = 0; i < challenge.answerHashes.length; i++) {
            if (challenge.answerHashes[i] == answerHash) {
                return true;
            }
        }
        return false;
    }

    function _forwardFee(uint256 amount) internal {
        if (amount == 0) {
            return;
        }
        (bool ok, ) = treasury.call{value: amount}("");
        require(ok, "Game: fee transfer failed");
    }
}
