const LOCAL_RPC_URL = "http://127.0.0.1:8545";
// Hardhat default account #2 (public test key, never use on real network).
const TEST_PRIVATE_KEY = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a";

const state = {
  config: null,
  provider: null,
  signer: null,
  account: null,
  token: null,
  game: null,
  exchange: null,
  refreshTimer: null,
  txInFlight: false,
  connectionMode: null
};

const metricNames = {
  0: "Harvest Count",
  1: "Total Collected",
  2: "Buy Volume",
  3: "Sell Volume",
  4: "Streak"
};

const connectBtn = document.getElementById("connectBtn");
const connectMetaMaskBtn = document.getElementById("connectMetaMaskBtn");
const harvestBtn = document.getElementById("harvestBtn");
const buyBtn = document.getElementById("buyBtn");
const sellBtn = document.getElementById("sellBtn");

const buyInput = document.getElementById("buyEthInput");
const sellInput = document.getElementById("sellTokenInput");

const statusText = document.getElementById("statusText");
const logArea = document.getElementById("logArea");

const walletAddressEl = document.getElementById("walletAddress");
const shardBalanceEl = document.getElementById("shardBalance");
const harvestCountEl = document.getElementById("harvestCount");
const totalCollectedEl = document.getElementById("totalCollected");
const buyVolumeEl = document.getElementById("buyVolume");
const sellVolumeEl = document.getElementById("sellVolume");
const streakValueEl = document.getElementById("streakValue");
const nextHarvestAtEl = document.getElementById("nextHarvestAt");

const harvestFeeInfoEl = document.getElementById("harvestFeeInfo");
const claimFeeInfoEl = document.getElementById("claimFeeInfo");
const cooldownInfoEl = document.getElementById("cooldownInfo");
const buyRateInfoEl = document.getElementById("buyRateInfo");
const sellRateInfoEl = document.getElementById("sellRateInfo");
const buyFeeInfoEl = document.getElementById("buyFeeInfo");
const sellFeeInfoEl = document.getElementById("sellFeeInfo");
const questListEl = document.getElementById("questList");
const chainBadgeEl = document.getElementById("chainBadge");

function logLine(message) {
  const line = document.createElement("div");
  line.className = "log-line";
  line.textContent = `${new Date().toLocaleTimeString()}  ${message}`;
  logArea.prepend(line);
}

function setStatus(message) {
  statusText.textContent = message;
}

function shortAddress(address) {
  if (!address) return "-";
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function formatToken(amount) {
  return Number(ethers.formatUnits(amount, 18)).toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  });
}

function formatCount(amount) {
  return Number(amount).toLocaleString();
}

function isCountMetric(metricId) {
  return metricId === 0 || metricId === 4;
}

function formatMetric(metricId, amount) {
  if (isCountMetric(metricId)) {
    return formatCount(amount);
  }
  return formatToken(amount);
}

function formatEth(amount) {
  return Number(ethers.formatEther(amount)).toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 6
  });
}

function formatEta(nextHarvestUnix) {
  const now = Math.floor(Date.now() / 1000);
  if (nextHarvestUnix <= now || nextHarvestUnix === 0) {
    return "Ready";
  }
  const delta = nextHarvestUnix - now;
  const m = Math.floor(delta / 60);
  const s = delta % 60;
  return `${m}m ${s}s`;
}

function setBusy(busy) {
  state.txInFlight = busy;
  connectBtn.disabled = busy;
  connectMetaMaskBtn.disabled = busy;
  harvestBtn.disabled = busy || !state.account;
  buyBtn.disabled = busy || !state.account;
  sellBtn.disabled = busy || !state.account;
}

async function loadConfig() {
  const response = await fetch("./config/contracts.json");
  if (!response.ok) {
    throw new Error("Missing frontend/config/contracts.json. Run deploy script first.");
  }
  state.config = await response.json();
}

function resetUI() {
  walletAddressEl.textContent = "-";
  shardBalanceEl.textContent = "0";
  harvestCountEl.textContent = "0";
  totalCollectedEl.textContent = "0";
  buyVolumeEl.textContent = "0";
  sellVolumeEl.textContent = "0";
  streakValueEl.textContent = "0";
  nextHarvestAtEl.textContent = "-";
  questListEl.innerHTML = "";
}

async function connectTestSession() {
  state.provider = new ethers.JsonRpcProvider(LOCAL_RPC_URL);
  await state.provider.getBlockNumber();

  const network = await state.provider.getNetwork();
  const chainId = Number(network.chainId);
  if (chainId !== Number(state.config.chainId)) {
    throw new Error(`Wrong chain: ${chainId}, expected ${state.config.chainId}.`);
  }

  state.signer = new ethers.Wallet(TEST_PRIVATE_KEY, state.provider);
  state.account = await state.signer.getAddress();
  state.connectionMode = "internal";

  initContracts();

  chainBadgeEl.className = "badge ok";
  chainBadgeEl.textContent = `Chain: ${chainId} internal test`;
  walletAddressEl.textContent = shortAddress(state.account);
  connectBtn.textContent = "Reconnect Internal Test";

  setStatus("Internal test mode active.");
  logLine(`Internal test wallet connected: ${state.account}`);
}

function initContracts() {
  state.token = new ethers.Contract(state.config.token.address, state.config.token.abi, state.signer);
  state.game = new ethers.Contract(state.config.game.address, state.config.game.abi, state.signer);
  state.exchange = new ethers.Contract(
    state.config.exchange.address,
    state.config.exchange.abi,
    state.signer
  );
}

async function ensureMetaMaskHardhatChain() {
  if (!window.ethereum) {
    throw new Error("MetaMask not found.");
  }

  const wantedChainHex = `0x${Number(state.config.chainId).toString(16)}`;
  const currentChainHex = await window.ethereum.request({ method: "eth_chainId" });

  if (currentChainHex === wantedChainHex) {
    return;
  }

  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: wantedChainHex }]
    });
  } catch (switchError) {
    if (switchError.code !== 4902) {
      throw switchError;
    }
    await window.ethereum.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: wantedChainHex,
          chainName: "Hardhat Local Test",
          rpcUrls: [LOCAL_RPC_URL],
          nativeCurrency: {
            name: "ETH",
            symbol: "ETH",
            decimals: 18
          }
        }
      ]
    });
  }
}

async function connectMetaMaskTestSession() {
  if (!window.ethereum) {
    throw new Error("MetaMask extension is required for this mode.");
  }

  await ensureMetaMaskHardhatChain();
  state.provider = new ethers.BrowserProvider(window.ethereum);
  await state.provider.send("eth_requestAccounts", []);
  state.signer = await state.provider.getSigner();
  state.account = await state.signer.getAddress();
  state.connectionMode = "metamask";

  const network = await state.provider.getNetwork();
  const chainId = Number(network.chainId);
  if (chainId !== Number(state.config.chainId)) {
    throw new Error(`Wrong chain: ${chainId}, expected ${state.config.chainId}.`);
  }

  initContracts();

  chainBadgeEl.className = "badge ok";
  chainBadgeEl.textContent = `Chain: ${chainId} metamask test`;
  walletAddressEl.textContent = shortAddress(state.account);
  connectMetaMaskBtn.textContent = "Reconnect MetaMask Test";

  setStatus("MetaMask test mode active.");
  logLine(`MetaMask test wallet connected: ${state.account}`);
}

function startRefreshLoop() {
  if (state.refreshTimer) {
    clearInterval(state.refreshTimer);
  }
  state.refreshTimer = setInterval(refreshAll, 9000);
}

async function refreshEconomyInfo() {
  const [actionFee, claimFee, cooldown, buyRate, sellRate, buyFee, sellFeeBps] = await Promise.all([
    state.game.actionFeeWei(),
    state.game.questClaimFeeWei(),
    state.game.harvestCooldown(),
    state.exchange.buyRatePerEth(),
    state.exchange.sellRatePerEth(),
    state.exchange.buyFeeWei(),
    state.exchange.sellFeeBps()
  ]);

  harvestFeeInfoEl.textContent = `Harvest Fee: ${formatEth(actionFee)} ETH`;
  claimFeeInfoEl.textContent = `Quest Claim Fee: ${formatEth(claimFee)} ETH`;
  cooldownInfoEl.textContent = `Cooldown: ${cooldown}s`;
  buyRateInfoEl.textContent = `Buy Rate: ${formatToken(buyRate)} SHARD / ETH`;
  sellRateInfoEl.textContent = `Sell Rate: ${formatToken(sellRate)} SHARD / ETH`;
  buyFeeInfoEl.textContent = `Buy Fee: ${formatEth(buyFee)} ETH`;
  sellFeeInfoEl.textContent = `Sell Fee: ${(Number(sellFeeBps) / 100).toFixed(2)}%`;
}

async function refreshPlayerInfo() {
  if (!state.account) return;
  const [balance, snap] = await Promise.all([
    state.token.balanceOf(state.account),
    state.game.playerSnapshot(state.account)
  ]);

  shardBalanceEl.textContent = formatToken(balance);
  harvestCountEl.textContent = formatCount(snap[0]);
  totalCollectedEl.textContent = formatToken(snap[1]);
  buyVolumeEl.textContent = formatToken(snap[2]);
  sellVolumeEl.textContent = formatToken(snap[3]);
  streakValueEl.textContent = formatCount(snap[4]);
  nextHarvestAtEl.textContent = formatEta(Number(snap[6]));
}

function buildQuestCard(questId, data) {
  const card = document.createElement("article");
  card.className = "quest-item";

  const title = document.createElement("h4");
  title.textContent = data.name;

  const metric = document.createElement("p");
  metric.textContent = `${metricNames[data.metric]}: ${formatMetric(data.metric, data.progress)} / ${formatMetric(
    data.metric,
    data.target
  )}`;

  const reward = document.createElement("p");
  reward.textContent = `Reward: ${formatToken(data.reward)} SHARD`;

  const flag = document.createElement("span");
  flag.className = "pill";
  flag.textContent = data.claimed ? "Claimed" : data.active ? "Active" : "Paused";

  const progressBar = document.createElement("div");
  progressBar.className = "progress-bar";

  const progressFill = document.createElement("div");
  progressFill.className = "progress-fill";
  const ratio = data.target === 0n ? 0 : Number((data.progress * 10000n) / data.target) / 100;
  progressFill.style.width = `${Math.min(100, ratio)}%`;
  progressBar.append(progressFill);

  const claimBtn = document.createElement("button");
  claimBtn.className = "btn btn-secondary";
  claimBtn.textContent = "Claim Reward";
  const canClaim = data.active && !data.claimed && data.progress >= data.target;
  claimBtn.disabled = !canClaim || state.txInFlight;
  claimBtn.addEventListener("click", async () => {
    await claimQuest(questId);
  });

  card.append(title, flag, metric, reward, progressBar, claimBtn);
  return card;
}

async function refreshQuests() {
  if (!state.account) return;
  const count = Number(await state.game.questCount());
  questListEl.innerHTML = "";
  for (let i = 0; i < count; i += 1) {
    const questRaw = await state.game.getQuest(i, state.account);
    const questData = {
      name: questRaw[0],
      metric: Number(questRaw[1]),
      target: questRaw[2],
      reward: questRaw[3],
      active: questRaw[4],
      claimed: questRaw[5],
      progress: questRaw[6]
    };
    questListEl.append(buildQuestCard(i, questData));
  }
}

async function refreshAll() {
  if (!state.account) return;
  try {
    await Promise.all([refreshEconomyInfo(), refreshPlayerInfo()]);
    await refreshQuests();
  } catch (error) {
    setStatus(error.shortMessage || error.message);
  }
}

async function harvest() {
  const fee = await state.game.actionFeeWei();
  setBusy(true);
  try {
    setStatus("Harvest transaction sent...");
    const tx = await state.game.harvest({ value: fee });
    await tx.wait();
    logLine(`Harvest complete: tx ${tx.hash.slice(0, 12)}...`);
    setStatus("Harvest success.");
  } finally {
    setBusy(false);
    await refreshAll();
  }
}

async function buyShards() {
  const value = buyInput.value.trim();
  if (!value || Number(value) <= 0) {
    throw new Error("Enter ETH amount to buy.");
  }

  setBusy(true);
  try {
    setStatus("Buy transaction sent...");
    const tx = await state.exchange.buyShards(0, { value: ethers.parseEther(value) });
    await tx.wait();
    logLine(`Bought SHARD with ${value} ETH`);
    setStatus("Buy success.");
  } finally {
    setBusy(false);
    await refreshAll();
  }
}

async function sellShards() {
  const value = sellInput.value.trim();
  if (!value || Number(value) <= 0) {
    throw new Error("Enter SHARD amount to sell.");
  }

  const tokenAmount = ethers.parseUnits(value, 18);
  const allowance = await state.token.allowance(state.account, state.config.exchange.address);
  const maxUint = (1n << 256n) - 1n;

  setBusy(true);
  try {
    if (allowance < tokenAmount) {
      setStatus("Approving SHARD spend...");
      const approveTx = await state.token.approve(state.config.exchange.address, maxUint);
      await approveTx.wait();
      logLine("Allowance approved for exchange.");
    }

    setStatus("Sell transaction sent...");
    const tx = await state.exchange.sellShards(tokenAmount, 0);
    await tx.wait();
    logLine(`Sold ${value} SHARD`);
    setStatus("Sell success.");
  } finally {
    setBusy(false);
    await refreshAll();
  }
}

async function claimQuest(questId) {
  setBusy(true);
  try {
    const fee = await state.game.questClaimFeeWei();
    setStatus(`Claiming quest #${questId}...`);
    const tx = await state.game.claimQuest(questId, { value: fee });
    await tx.wait();
    logLine(`Quest ${questId} claimed.`);
    setStatus("Quest claimed.");
  } finally {
    setBusy(false);
    await refreshAll();
  }
}

async function bootstrap() {
  resetUI();
  setBusy(false);
  try {
    await loadConfig();
    setStatus("Config loaded. Select one test mode.");
    logLine("Frontend config loaded.");
  } catch (error) {
    setStatus(error.message);
    logLine(error.message);
    return;
  }

  connectBtn.addEventListener("click", async () => {
    setBusy(true);
    try {
      await connectTestSession();
      await refreshAll();
      startRefreshLoop();
    } catch (error) {
      setStatus(error.shortMessage || error.message);
      logLine(error.shortMessage || error.message);
    } finally {
      setBusy(false);
    }
  });

  connectMetaMaskBtn.addEventListener("click", async () => {
    setBusy(true);
    try {
      await connectMetaMaskTestSession();
      await refreshAll();
      startRefreshLoop();
    } catch (error) {
      setStatus(error.shortMessage || error.message);
      logLine(error.shortMessage || error.message);
    } finally {
      setBusy(false);
    }
  });

  harvestBtn.addEventListener("click", async () => {
    try {
      await harvest();
    } catch (error) {
      setStatus(error.shortMessage || error.message);
      logLine(error.shortMessage || error.message);
    }
  });

  buyBtn.addEventListener("click", async () => {
    try {
      await buyShards();
    } catch (error) {
      setStatus(error.shortMessage || error.message);
      logLine(error.shortMessage || error.message);
    }
  });

  sellBtn.addEventListener("click", async () => {
    try {
      await sellShards();
    } catch (error) {
      setStatus(error.shortMessage || error.message);
      logLine(error.shortMessage || error.message);
    }
  });

  if (window.ethereum) {
    window.ethereum.on("accountsChanged", async () => {
      if (state.connectionMode !== "metamask") return;
      try {
        await connectMetaMaskTestSession();
        await refreshAll();
      } catch (error) {
        setStatus(error.shortMessage || error.message);
      }
    });

    window.ethereum.on("chainChanged", async () => {
      if (state.connectionMode !== "metamask") return;
      window.location.reload();
    });
  }
}

bootstrap();
