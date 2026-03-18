#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const http = require("http");
const { io } = require("socket.io-client");

const ROOM_CODE = process.argv[2]?.trim()?.toUpperCase();
const BACKEND_PORT = Number(process.env.BACKEND_PORT || process.env.PORT || 5000);
const BOT_NAMES = ["Bot_Alpha", "Bot_Bravo", "Bot_Charlie"];
const MAX_PLAYERS = 4;

if (!ROOM_CODE) {
  console.error("");
  console.error("Room code required.");
  console.error("Usage: npm run join-bots -- ROOMCODE");
  console.error("");
  process.exit(1);
}

function getServerCandidates() {
  const envUrl = process.env.SERVER_URL?.trim();
  let frontendFallbackUrl = null;

  try {
    const constantsPath = path.resolve(
      __dirname,
      "../../../frontend/src/utils/constants.js"
    );
    const contents = fs.readFileSync(constantsPath, "utf8");
    const ipMatch = contents.match(/const FALLBACK_LOCAL_IP = '([^']+)'/);

    if (ipMatch?.[1]) {
      frontendFallbackUrl = `http://${ipMatch[1]}:${BACKEND_PORT}`;
    }
  } catch (error) {
    frontendFallbackUrl = null;
  }

  return [...new Set([
    envUrl,
    `http://127.0.0.1:${BACKEND_PORT}`,
    `http://localhost:${BACKEND_PORT}`,
    frontendFallbackUrl,
  ].filter(Boolean))];
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function httpGet(url) {
  return new Promise((resolve, reject) => {
    const request = http.get(url, (response) => {
      let body = "";
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => {
        resolve({ statusCode: response.statusCode, body });
      });
    });

    request.on("error", reject);
    request.setTimeout(3000, () => {
      request.destroy(new Error("Timed out"));
    });
  });
}

async function findWorkingServer() {
  const candidates = getServerCandidates();

  for (const serverUrl of candidates) {
    try {
      const health = await httpGet(`${serverUrl}/health`);
      if (health.statusCode === 200) {
        console.log(`[Health] OK at ${serverUrl}`);
        return serverUrl;
      }
      console.log(`[Health] ${serverUrl} returned ${health.statusCode}`);
    } catch (error) {
      console.log(`[Health] ${serverUrl} failed: ${error.message}`);
    }
  }

  throw new Error(
    `Backend is not reachable on port ${BACKEND_PORT}. Start the server first with: npm start`
  );
}

function connectSocket(serverUrl, label) {
  return new Promise((resolve, reject) => {
    const socket = io(serverUrl, {
      transports: ["websocket"],
      timeout: 6000,
      reconnection: false,
      forceNew: true,
    });

    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error("Connection timed out"));
    }, 7000);

    socket.once("connect", () => {
      clearTimeout(timer);
      console.log(`[${label}] Connected to ${serverUrl} as ${socket.id}`);
      resolve(socket);
    });

    socket.once("connect_error", (error) => {
      clearTimeout(timer);
      socket.disconnect();
      reject(error);
    });
  });
}

function waitForRoomUpdate(socket) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      socket.off("roomUpdate", handleRoomUpdate);
      resolve(null);
    }, 2000);

    function handleRoomUpdate(players) {
      clearTimeout(timer);
      socket.off("roomUpdate", handleRoomUpdate);
      resolve(players);
    }

    socket.on("roomUpdate", handleRoomUpdate);
  });
}

async function joinRoomAndReadPlayers(socket, name) {
  const roomUpdatePromise = waitForRoomUpdate(socket);

  const ack = await new Promise((resolve) => {
    socket.emit("joinRoom", { roomCode: ROOM_CODE, name }, resolve);
  });

  if (!ack?.success) {
    throw new Error(ack?.message || "Join room failed");
  }

  const playersFromUpdate = await roomUpdatePromise;
  const players =
    playersFromUpdate ||
    (Array.isArray(ack.players) ? ack.players : ack.player ? [ack.player] : []);

  return { ack, players };
}

function pickSuit(cards) {
  const counts = cards.reduce((accumulator, card) => {
    accumulator[card.suit] = (accumulator[card.suit] || 0) + 1;
    return accumulator;
  }, {});

  const topSuit = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return topSuit?.[0] || "spades";
}

const RANK_ORDER = {
  '2': 1,
  '3': 2,
  '4': 3,
  '5': 4,
  '6': 5,
  '7': 6,
  '8': 7,
  '9': 8,
  '10': 9,
  J: 10,
  Q: 11,
  K: 12,
  A: 13,
};

function sortHand(cards) {
  return [...cards].sort((firstCard, secondCard) => {
    if (firstCard.suit === secondCard.suit) {
      return RANK_ORDER[secondCard.rank] - RANK_ORDER[firstCard.rank];
    }

    return firstCard.suit.localeCompare(secondCard.suit);
  });
}

function chooseCardToPlay(hand, gameState) {
  const sortedHand = sortHand(hand);
  const roundSuit = gameState.roundSuit;
  const sirSuit = gameState.sirSuit;
  const currentWinningCut = gameState.tableCards
    .filter((entry) => entry.card.suit === sirSuit)
    .sort((a, b) => RANK_ORDER[b.card.rank] - RANK_ORDER[a.card.rank])[0];

  if (!sortedHand.length) {
    return null;
  }

  if (!roundSuit) {
    const groupedBySuit = sortedHand.reduce((accumulator, card) => {
      if (!accumulator[card.suit]) {
        accumulator[card.suit] = [];
      }

      accumulator[card.suit].push(card);
      return accumulator;
    }, {});

    const bestLeadSuit = Object.entries(groupedBySuit)
      .filter(([suit]) => suit !== sirSuit)
      .sort((firstEntry, secondEntry) => {
        if (secondEntry[1].length !== firstEntry[1].length) {
          return secondEntry[1].length - firstEntry[1].length;
        }

        return (
          RANK_ORDER[secondEntry[1][0].rank] -
          RANK_ORDER[firstEntry[1][0].rank]
        );
      })[0];

    if (bestLeadSuit?.[1]?.length) {
      return bestLeadSuit[1][0];
    }

    return sortedHand[0];
  }

  const followCards = sortedHand.filter((card) => card.suit === roundSuit);
  if (followCards.length > 0) {
    return followCards[0];
  }

  const cutCards = sortedHand.filter((card) => card.suit === sirSuit);
  if (cutCards.length > 0) {
    if (!currentWinningCut) {
      return cutCards[0];
    }

    const winningCutValue = RANK_ORDER[currentWinningCut.card.rank];
    const higherCut = cutCards.find(
      (card) => RANK_ORDER[card.rank] > winningCutValue
    );

    return (
      higherCut ||
      sortedHand.find((card) => card.suit !== sirSuit) ||
      cutCards[cutCards.length - 1]
    );
  }

  return [...sortedHand].reverse().find((card) => card.suit !== sirSuit) || sortedHand[sortedHand.length - 1];
}

function enableBotAutoPlay(socket, label, roomCode) {
  let hand = [];
  const gameState = {
    sirSuit: null,
    sirDeclarerId: null,
    currentTurnPlayerId: null,
    roundSuit: null,
    tableCards: [],
  };

  async function playWhenMyTurn(leadSuit = null) {
    const card = chooseCardToPlay(hand, {
      ...gameState,
      roundSuit: leadSuit ?? gameState.roundSuit,
    });

    if (!card) {
      console.log(`[${label}] no playable card found`);
      return;
    }

    console.log(
      `[${label}] playing ${card.rank} of ${card.suit}`
    );

    socket.emit("playCard", { roomCode, card });
  }

  socket.on("receiveCards", (payload) => {
    hand = sortHand(payload?.cards || []);
    console.log(
      `[${label}] received ${hand.length} card(s)${payload?.firstPhase ? " (first phase)" : ""}`
    );
  });

  socket.on("chooseSirDeclarer", async (payload) => {
    if (payload?.captainId !== socket.id) {
      return;
    }

    await delay(500);
    socket.emit("selectSirDeclarer", {
      roomCode,
      selectedPlayerId: socket.id,
    });
  });

  socket.on("sirDeclarerSelected", async (payload) => {
    const declarerId = payload?.sirDeclarerId || payload?.declarerId;
    if (declarerId !== socket.id) {
      return;
    }

    await delay(800);
    gameState.sirDeclarerId = declarerId;
    socket.emit("declareSir", {
      roomCode,
      suit: pickSuit(hand),
    });
  });

  socket.on("sirDeclared", (payload) => {
    gameState.sirSuit = payload?.sirSuit || null;
    gameState.roundSuit = null;
    gameState.tableCards = [];
  });

  socket.on("gameStart", async (payload) => {
    if (payload?.firstTurn !== socket.id) {
      return;
    }

    gameState.currentTurnPlayerId = payload.firstTurn;
    gameState.roundSuit = null;
    gameState.tableCards = [];

    await delay(800);
    await playWhenMyTurn(null);
  });

  socket.on("cardPlayed", async (payload) => {
    gameState.tableCards.push(payload);
    gameState.currentTurnPlayerId = payload?.nextPlayerId || null;

    if (gameState.tableCards.length === 1) {
      gameState.roundSuit = payload?.card?.suit || null;
    }

    if (payload?.nextPlayerId !== socket.id) {
      return;
    }

    await delay(650);
    await playWhenMyTurn(gameState.roundSuit);
  });

  socket.on("roundResult", async (payload) => {
    gameState.tableCards = [];
    gameState.roundSuit = null;
    gameState.currentTurnPlayerId = payload?.nextPlayerId || payload?.winnerPlayerId || null;

    if (gameState.currentTurnPlayerId === socket.id) {
      await delay(800);
      await playWhenMyTurn(null);
    }
  });

  socket.on("handUpdated", (payload) => {
    hand = sortHand(payload?.cards || []);
  });

  socket.on("invalidMove", (message) => {
    console.log(`[${label}] invalidMove: ${message}`);
  });
}

async function main() {
  console.log("");
  console.log("CARD BATTLE - BOT JOINER");
  console.log("========================");
  console.log(`Room: ${ROOM_CODE}`);
  console.log("");

  const serverUrl = await findWorkingServer();
  console.log(`Using backend: ${serverUrl}`);

  const connectedBots = [];

  try {
    const scoutSocket = await connectSocket(serverUrl, "Bot1");
    const scoutResult = await joinRoomAndReadPlayers(scoutSocket, BOT_NAMES[0]);

    console.log(
      `[Bot1] joined room ${scoutResult.ack.roomCode}. Players now: ${scoutResult.players.length}`
    );

    enableBotAutoPlay(scoutSocket, "Bot1", ROOM_CODE);
    connectedBots.push(scoutSocket);

    const additionalBotsNeeded = Math.max(0, MAX_PLAYERS - scoutResult.players.length);

    for (let index = 0; index < additionalBotsNeeded; index += 1) {
      const label = `Bot${index + 2}`;
      const name = BOT_NAMES[index + 1] || label;

      await delay(500);

      const botSocket = await connectSocket(serverUrl, label);
      const joinResult = await joinRoomAndReadPlayers(botSocket, name);

      console.log(
        `[${label}] joined room ${joinResult.ack.roomCode}. Players now: ${joinResult.players.length}`
      );

      enableBotAutoPlay(botSocket, label, ROOM_CODE);
      connectedBots.push(botSocket);
    }

    console.log("");
    console.log(`Bots connected successfully: ${connectedBots.length}`);
    console.log("Keep this terminal open while testing. Press Ctrl+C to stop bots.");

    const shutdown = () => {
      connectedBots.forEach((socket) => socket.disconnect());
      process.exit(0);
    };

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  } catch (error) {
    connectedBots.forEach((socket) => socket.disconnect());
    console.error("");
    console.error(`Bot join failed: ${error.message}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error("");
  console.error(`Bot join failed: ${error.message}`);
  process.exit(1);
});
