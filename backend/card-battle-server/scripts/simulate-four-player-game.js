const { io } = require("socket.io-client");

const SERVER_URL = process.env.SERVER_URL || "http://127.0.0.1:5000";
const PLAYER_NAMES = ["Alice", "Bob", "Carol", "Dave"];

const RANK_ORDER = {
  "2": 1,
  "3": 2,
  "4": 3,
  "5": 4,
  "6": 5,
  "7": 6,
  "8": 7,
  "9": 8,
  "10": 9,
  J: 10,
  Q: 11,
  K: 12,
  A: 13,
};

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function log(message, payload) {
  if (payload === undefined) {
    console.log(message);
    return;
  }

  console.log(message, JSON.stringify(payload));
}

function sortHand(cards) {
  return [...cards].sort((firstCard, secondCard) => {
    if (firstCard.suit === secondCard.suit) {
      return RANK_ORDER[secondCard.rank] - RANK_ORDER[firstCard.rank];
    }

    return firstCard.suit.localeCompare(secondCard.suit);
  });
}

function chooseSirFromHand(cards) {
  const suitScores = cards.reduce((accumulator, card) => {
    accumulator[card.suit] = (accumulator[card.suit] || 0) + RANK_ORDER[card.rank];
    return accumulator;
  }, {});

  return Object.entries(suitScores).sort((a, b) => b[1] - a[1])[0][0];
}

function chooseCardToPlay(player, game) {
  const sortedHand = sortHand(player.hand);
  const roundSuit = game.roundSuit;
  const sirSuit = game.sirSuit;
  const currentWinningCut = game.tableCards
    .filter((entry) => entry.card.suit === sirSuit)
    .sort((a, b) => RANK_ORDER[b.card.rank] - RANK_ORDER[a.card.rank])[0];

  if (!roundSuit) {
    const nonSirHighCard = sortedHand.find((card) => card.suit !== sirSuit);
    return nonSirHighCard || sortedHand[0];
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
    const higherCut = cutCards.find((card) => RANK_ORDER[card.rank] > winningCutValue);
    return higherCut || sortedHand.find((card) => card.suit !== sirSuit) || cutCards[cutCards.length - 1];
  }

  return sortedHand[sortedHand.length - 1];
}

async function playWhenStillValid(player, game) {
  if (game.finished) {
    return;
  }

  if (game.currentTurnPlayerId !== player.id) {
    return;
  }

  if (game.tableCards.length >= 4) {
    return;
  }

  const card = chooseCardToPlay(player, game);
  if (!card) {
    return;
  }

  player.socket.emit("playCard", {
    roomCode: game.roomCode,
    card,
  });
}

async function main() {
  const players = PLAYER_NAMES.map((name) => ({
    name,
    socket: io(SERVER_URL, { transports: ["websocket"] }),
    id: null,
    roomCode: null,
    hand: [],
    team: null,
    isCaptain: false,
  }));

  const game = {
    roomCode: null,
    players: [],
    tossWinnerTeam: null,
    sirDeclarerId: null,
    sirSuit: null,
    roundSuit: null,
    tableCards: [],
    currentTurnPlayerId: null,
    teamScores: {
      teamA: 0,
      teamB: 0,
    },
    finished: false,
    seenEvents: new Set(),
  };

  function markSeen(key) {
    if (game.seenEvents.has(key)) {
      return true;
    }

    game.seenEvents.add(key);

    setTimeout(() => {
      game.seenEvents.delete(key);
    }, 3000);

    return false;
  }

  function getPlayerBySocketId(socketId) {
    return players.find((player) => player.id === socketId);
  }

  function registerPlayerListeners(player) {
    player.socket.on("connect", () => {
      player.id = player.socket.id;
      log(`[connect] ${player.name}`, { id: player.id });
    });

    player.socket.on("roomUpdate", (roomPlayers) => {
      game.players = roomPlayers;

      roomPlayers.forEach((roomPlayer) => {
        const localPlayer = getPlayerBySocketId(roomPlayer.id);
        if (localPlayer) {
          localPlayer.team = roomPlayer.team;
          localPlayer.isCaptain = roomPlayer.isCaptain;
        }
      });

      log("[roomUpdate]", roomPlayers.map((roomPlayer) => ({
        name: roomPlayer.name,
        team: roomPlayer.team,
        captain: roomPlayer.isCaptain,
      })));
    });

    player.socket.on("tossResult", (payload) => {
      game.tossWinnerTeam = payload.tossWinnerTeam;
      log("[tossResult]", payload);
    });

    player.socket.on("tossCallRequest", async () => {
      await delay(700);
      player.socket.emit("callToss", {
        roomCode: game.roomCode,
        choice: "heads",
      });
    });

    player.socket.on("chooseSirDeclarer", async (payload) => {
      if (payload?.captainId !== player.id) {
        return;
      }

      const sameTeamPlayers = game.players.filter(
        (roomPlayer) => roomPlayer.team === game.tossWinnerTeam
      );
      const chosenPlayer = sameTeamPlayers.find((roomPlayer) => roomPlayer.id !== player.id) || sameTeamPlayers[0];

      log("[chooseSirDeclarer]", {
        captain: player.name,
        selected: chosenPlayer.name,
      });

      await delay(300);
      player.socket.emit("selectSirDeclarer", {
        roomCode: game.roomCode,
        selectedPlayerId: chosenPlayer.id,
      });
    });

    player.socket.on("sirDeclarerSelected", (payload) => {
      game.sirDeclarerId = payload.sirDeclarerId;
      log("[sirDeclarerSelected]", payload);
    });

    player.socket.on("receiveCards", async (payload) => {
      player.hand = sortHand(payload.cards);
      log(`[receiveCards] ${player.name}`, {
        firstPhase: payload.firstPhase,
        count: player.hand.length,
      });

      if (payload.firstPhase && player.id === game.sirDeclarerId) {
        const suit = chooseSirFromHand(player.hand);
        log("[declareSir]", { player: player.name, suit });
        await delay(300);
        player.socket.emit("declareSir", {
          roomCode: game.roomCode,
          suit,
        });
        return;
      }

      if (!payload.firstPhase && player.id === game.sirDeclarerId) {
        await delay(350);
        game.currentTurnPlayerId = game.sirDeclarerId;
        await playWhenStillValid(player, game);
      }
    });

    player.socket.on("sirDeclared", (payload) => {
      game.sirSuit = payload.sirSuit;
      game.roundSuit = null;
      log("[sirDeclared]", payload);
    });

    player.socket.on("handUpdated", (payload) => {
      player.hand = sortHand(payload.cards);
    });

    player.socket.on("cardPlayed", async (payload) => {
      const seen = markSeen(
        `card:${payload.playerId}:${payload.card.suit}:${payload.card.rank}:${payload.nextPlayerId}`
      );
      if (!seen) {
        game.tableCards.push(payload);
        game.currentTurnPlayerId = payload.nextPlayerId;

        if (game.tableCards.length === 1) {
          game.roundSuit = payload.card.suit;
        }

        log("[cardPlayed]", {
          playerId: payload.playerId,
          card: payload.card,
          nextPlayerId: payload.nextPlayerId,
        });
      }

      if (payload.nextPlayerId === player.id && !game.finished && game.tableCards.length < 4) {
        await delay(250);
        await playWhenStillValid(player, game);
      }
    });

    player.socket.on("roundResult", async (payload) => {
      const seen = markSeen(
        `round:${payload.winnerPlayerId}:${payload.teamScores.teamA}:${payload.teamScores.teamB}:${payload.roundNumber}`
      );
      if (!seen) {
        game.teamScores = payload.teamScores;
        game.currentTurnPlayerId = payload.nextPlayerId;
        game.tableCards = [];
        game.roundSuit = null;

        log("[roundResult]", payload);
      }

      if (!game.finished && payload.nextPlayerId === player.id) {
        await delay(350);
        await playWhenStillValid(player, game);
      }
    });

    player.socket.on("gameOver", (payload) => {
      const seen = markSeen(`gameOver:${payload.teamA}:${payload.teamB}`);
      if (seen) {
        return;
      }

      game.finished = true;
      game.teamScores = payload;
      log("[gameOver]", payload);

      setTimeout(() => {
        players.forEach((connectedPlayer) => connectedPlayer.socket.disconnect());
        process.exit(0);
      }, 800);
    });

    player.socket.on("invalidMove", (payload) => {
      log(`[invalidMove] ${player.name}`, payload);
      players.forEach((connectedPlayer) => connectedPlayer.socket.disconnect());
      process.exit(1);
    });
  }

  players.forEach(registerPlayerListeners);

  await Promise.all(
    players.map(
      (player) =>
        new Promise((resolve) => {
          if (player.socket.connected) {
            resolve();
            return;
          }

          player.socket.once("connect", resolve);
        })
    )
  );

  const host = players[0];
  const createResponse = await new Promise((resolve) => {
    host.socket.emit("createRoom", { name: host.name }, resolve);
  });

  if (!createResponse.success) {
    throw new Error("Failed to create room");
  }

  host.id = createResponse.player.id;
  host.roomCode = createResponse.roomCode;
  game.roomCode = createResponse.roomCode;
  log("[createRoom]", createResponse);

  for (const player of players.slice(1)) {
    const joinResponse = await new Promise((resolve) => {
      player.socket.emit(
        "joinRoom",
        { roomCode: game.roomCode, name: player.name },
        resolve
      );
    });

    if (!joinResponse.success) {
      throw new Error(`Failed to join room for ${player.name}`);
    }

    player.id = joinResponse.player.id;
    player.roomCode = game.roomCode;
    log("[joinRoom]", {
      player: player.name,
      roomCode: game.roomCode,
    });
  }

}

main().catch((error) => {
  console.error("[simulate-four-player-game] failed", error);
  process.exit(1);
});
