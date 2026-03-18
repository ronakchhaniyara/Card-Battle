const generateRoomCode = require("../utils/generateCode");
const { GAME_STATES } = require("../config/constants");
const { createDeck, shuffleDeck } = require("./deck");
const { createRoomState } = require("./gameState");
const { getWinningCard } = require("./trickLogic");

const rooms = {};

function getPlayerIndex(room, playerId) {
  return room.players.findIndex((player) => player.id === playerId);
}

function getNextClockwiseIndex(room, startIndex) {
  if (!room.players.length) {
    return -1;
  }

  return (startIndex + 1) % room.players.length;
}

function dealCardsClockwise(room, startPlayerId, cardsPerPlayer) {
  const startIndex = getPlayerIndex(room, startPlayerId);
  if (startIndex === -1) {
    return null;
  }

  let currentIndex = startIndex;

  for (let dealtCount = 0; dealtCount < cardsPerPlayer; dealtCount += 1) {
    for (let playerOffset = 0; playerOffset < room.players.length; playerOffset += 1) {
      const player = room.players[currentIndex];
      const nextCard = room.deck.shift();

      if (!player || !nextCard) {
        return null;
      }

      player.hand.push(nextCard);
      currentIndex = getNextClockwiseIndex(room, currentIndex);
    }
  }

  return room.players;
}

function sortHandDescending(player) {
  player.hand.sort((firstCard, secondCard) => {
    if (firstCard.suit === secondCard.suit) {
      return secondCard.value - firstCard.value;
    }

    return firstCard.suit.localeCompare(secondCard.suit);
  });
}

function createRoom(hostSocketId, hostName) {
  let roomCode = generateRoomCode();

  while (rooms[roomCode]) {
    roomCode = generateRoomCode();
  }

  rooms[roomCode] = createRoomState(roomCode, hostSocketId);
  addPlayer(roomCode, hostSocketId, hostName);

  return rooms[roomCode];
}

function addPlayer(roomCode, socketId, playerName) {
  const room = rooms[roomCode];
  if (!room) return null;
  if (room.players.length >= 4) return null;

  const team = room.players.length % 2 === 0 ? "A" : "B";

  const player = {
    id: socketId,
    name: playerName,
    team,
    hand: [],
    isCaptain: room.players.filter((existingPlayer) => existingPlayer.team === team).length === 0,
  };

  room.players.push(player);

  return player;
}

function getRoom(roomCode) {
  return rooms[roomCode];
}

function startToss(roomCode, tossChoice) {
  const room = rooms[roomCode];
  if (!room) return null;
  if (room.players.length !== 4) return null;

  room.gameState = GAME_STATES.TOSS;

  const normalizedChoice = String(tossChoice || "").toLowerCase();
  const flipResult = Math.random() < 0.5 ? "heads" : "tails";
  const hostPlayer = room.players.find((player) => player.id === room.hostId);
  const hostTeam = hostPlayer?.team || "A";
  const tossWinnerTeam =
    normalizedChoice === flipResult ? hostTeam : hostTeam === "A" ? "B" : "A";
  const captain = room.players.find(
    (player) => player.team === tossWinnerTeam && player.isCaptain
  );

  room.tossWinnerTeam = tossWinnerTeam;
  room.tossCaptainId = captain ? captain.id : null;
  room.tossChoice = normalizedChoice;
  room.tossResult = flipResult;

  return {
    tossChoice: normalizedChoice,
    flipResult,
    tossWinnerTeam,
    captainId: captain ? captain.id : null,
  };
}

function selectSirDeclarer(roomCode, captainId, selectedPlayerId) {
  const room = rooms[roomCode];
  if (!room) {
    return { error: "Room not found" };
  }

  if (room.gameState !== GAME_STATES.TOSS) {
    return { error: "Sir declarer can only be selected after toss" };
  }

  if (captainId !== room.tossCaptainId) {
    return { error: "Only toss-winning captain can select the Sir declarer" };
  }

  const captain = room.players.find((player) => player.id === captainId);
  const selectedPlayer = room.players.find((player) => player.id === selectedPlayerId);

  if (!captain || !selectedPlayer) {
    return { error: "Invalid player selection" };
  }

  if (captain.team !== selectedPlayer.team) {
    return { error: "Captain can only choose self or teammate as Sir declarer" };
  }

  room.sirDeclarerId = selectedPlayerId;
  room.gameState = GAME_STATES.SIR_SELECTION;

  return {
    success: true,
    sirDeclarerId: selectedPlayerId,
  };
}

function firstDistribution(roomCode) {
  const room = rooms[roomCode];
  if (!room || !room.sirDeclarerId) return null;

  room.deck = shuffleDeck(createDeck());
  room.roundCards = [];
  room.currentRoundCards = [];
  room.roundSuit = null;
  room.roundNumber = 1;
  room.pendingRoundResolution = false;
  room.teamScores = {
    teamA: 0,
    teamB: 0,
  };

  room.players.forEach((player) => {
    player.hand = [];
  });

  if (!dealCardsClockwise(room, room.sirDeclarerId, 5)) {
    return null;
  }

  return room.players;
}

function declareSir(roomCode, suit) {
  const room = rooms[roomCode];
  if (!room) return null;

  room.sirSuit = suit;
  room.gameState = GAME_STATES.DISTRIBUTING;

  return room.sirSuit;
}

function finalDistribution(roomCode) {
  const room = rooms[roomCode];
  if (!room || !room.sirDeclarerId) return null;

  if (!dealCardsClockwise(room, room.sirDeclarerId, 4)) {
    return null;
  }

  if (!dealCardsClockwise(room, room.sirDeclarerId, 4)) {
    return null;
  }

  room.players.forEach((player) => {
    sortHandDescending(player);
  });

  room.gameState = GAME_STATES.PLAYING;
  room.currentTurnIndex = getPlayerIndex(room, room.sirDeclarerId);

  return room.players;
}

function playCard(roomCode, playerId, card) {
  const room = rooms[roomCode];
  if (!room) return { error: "Room not found" };
  if (room.gameState !== GAME_STATES.PLAYING) {
    return { error: "Game is not in playing state" };
  }
  if (room.pendingRoundResolution || room.roundCards.length >= 4) {
    return { error: "Round is being resolved" };
  }

  const playerIndex = getPlayerIndex(room, playerId);
  if (playerIndex === -1) {
    return { error: "Player not found" };
  }

  if (playerIndex !== room.currentTurnIndex) {
    return { error: "Not your turn" };
  }

  const player = room.players[playerIndex];
  const cardIndex = player.hand.findIndex(
    (handCard) => handCard.suit === card.suit && handCard.rank === card.rank
  );

  if (cardIndex === -1) {
    return { error: "Invalid card" };
  }

  if (room.roundCards.length > 0) {
    const hasRoundSuit = player.hand.some((handCard) => handCard.suit === room.roundSuit);

    if (hasRoundSuit && card.suit !== room.roundSuit) {
      return { error: "Must follow suit" };
    }
  }

  if (room.roundCards.length === 0) {
    room.roundSuit = card.suit;
  }

  player.hand.splice(cardIndex, 1);

  room.roundCards.push({
    playerId,
    ...card,
  });
  room.currentRoundCards = [...room.roundCards];
  const roundComplete = room.roundCards.length === room.players.length;
  if (roundComplete) {
    room.pendingRoundResolution = true;
    room.currentTurnIndex = -1;
  } else {
    room.currentTurnIndex = getNextClockwiseIndex(room, room.currentTurnIndex);
  }

  return {
    success: true,
    roundCards: room.roundCards,
    nextPlayerId:
      roundComplete || room.currentTurnIndex === -1
        ? null
        : room.players[room.currentTurnIndex].id,
    roundComplete,
  };
}

function evaluateRound(roomCode) {
  const room = rooms[roomCode];
  if (!room) return null;
  if (room.roundCards.length !== 4) return null;

  const winningCard = getWinningCard(room.roundCards, room.roundSuit, room.sirSuit);
  if (!winningCard) return null;

  const winnerPlayer = room.players.find((player) => player.id === winningCard.playerId);
  if (!winnerPlayer) return null;

  if (winnerPlayer.team === "A") {
    room.teamScores.teamA += 1;
  } else {
    room.teamScores.teamB += 1;
  }

  room.roundNumber += 1;

  if (room.teamScores.teamA === 7 || room.teamScores.teamB === 7) {
    room.gameState = GAME_STATES.GAME_OVER;
  }

  room.roundCards = [];
  room.currentRoundCards = [];
  room.roundSuit = null;
  room.pendingRoundResolution = false;
  
  // Only set next turn if game is not over
  if (room.gameState !== GAME_STATES.GAME_OVER) {
    room.currentTurnIndex = getPlayerIndex(room, winnerPlayer.id);
  } else {
    room.currentTurnIndex = -1;
  }

  return {
    winnerPlayerId: winnerPlayer.id,
    teamScores: room.teamScores,
    roundNumber: room.roundNumber,
    nextPlayerId: room.gameState === GAME_STATES.GAME_OVER 
      ? null 
      : room.players[room.currentTurnIndex]?.id || null,
    gameOver: room.gameState === GAME_STATES.GAME_OVER,
  };
}

module.exports = {
  createRoom,
  addPlayer,
  getRoom,
  startToss,
  selectSirDeclarer,
  firstDistribution,
  declareSir,
  finalDistribution,
  playCard,
  evaluateRound,
};
