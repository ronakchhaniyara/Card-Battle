const {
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
} = require("../game/roomManager");

function registerGameSocket(io) {
  io.on("connection", (socket) => {
    console.log("Player connected:", socket.id);

    socket.on("createRoom", ({ name }, callback) => {
      const room = createRoom(socket.id, name);

      socket.join(room.roomCode);

      socket.emit("roomCreated", {
        success: true,
        roomCode: room.roomCode,
        player: room.players[0],
        players: room.players,
      });

      callback({
        success: true,
        roomCode: room.roomCode,
        player: room.players[0],
        players: room.players,
      });

      io.to(room.roomCode).emit("roomUpdate", room.players);
    });

    socket.on("joinRoom", ({ roomCode, name }, callback) => {
      const player = addPlayer(roomCode, socket.id, name);
      if (!player) {
        return callback({ success: false, message: "Room full or invalid" });
      }

      socket.join(roomCode);

      const room = getRoom(roomCode);
      io.to(roomCode).emit("roomUpdate", room.players);

      if (room.players.length === 4 && room.hostId) {
        io.to(room.hostId).emit("tossCallRequest", {
          message: "Choose heads or tails for the toss.",
        });
      }

      socket.emit("roomJoined", {
        success: true,
        roomCode,
        player,
        players: room.players,
      });

      callback({ success: true, roomCode, player, players: room.players });
    });

    socket.on("callToss", ({ roomCode, choice }) => {
      const room = getRoom(roomCode);
      if (!room) return;

      if (socket.id !== room.hostId) {
        socket.emit("invalidMove", "Only room creator can call heads or tails.");
        return;
      }

      const tossData = startToss(roomCode, choice);
      if (!tossData) {
        socket.emit("invalidMove", "Unable to start toss.");
        return;
      }

      io.to(roomCode).emit("tossResult", {
        message: `${tossData.flipResult.toUpperCase()} came up. Team ${tossData.tossWinnerTeam} won the toss.`,
        tossWinnerTeam: tossData.tossWinnerTeam,
        flipResult: tossData.flipResult,
        tossChoice: tossData.tossChoice,
      });

      setTimeout(() => {
        if (tossData.captainId) {
          io.to(roomCode).emit("chooseSirDeclarer", {
            message: "Toss-winning captain is choosing who will declare Sir.",
            captainId: tossData.captainId,
          });
        }
      }, 2500);
    });

    socket.on("selectSirDeclarer", ({ roomCode, selectedPlayerId }) => {
      const selectionResult = selectSirDeclarer(
        roomCode,
        socket.id,
        selectedPlayerId
      );
      if (selectionResult.error) {
        socket.emit("invalidMove", selectionResult.error);
        return;
      }

      const room = getRoom(roomCode);
      if (!room) return;

      io.to(roomCode).emit("sirDeclarerSelected", {
        sirDeclarerId: selectedPlayerId,
        declarerId: selectedPlayerId,
      });

      const players = firstDistribution(roomCode);
      if (!players) return;

      players.forEach((player) => {
        io.to(player.id).emit("receiveCards", {
          cards: player.hand,
          firstPhase: true,
        });
      });
    });

    socket.on("declareSir", ({ roomCode, suit }) => {
      const room = getRoom(roomCode);
      if (!room) return;
      if (socket.id !== room.sirDeclarerId) return;

      declareSir(roomCode, suit);

      io.to(roomCode).emit("sirDeclared", {
        sirSuit: suit,
      });

      const players = finalDistribution(roomCode);
      if (!players) return;

      players.forEach((player) => {
        io.to(player.id).emit("receiveCards", {
          cards: player.hand,
          firstPhase: false,
        });
      });

      io.to(roomCode).emit("gameStart", {
        firstTurn: room.sirDeclarerId,
      });
    });

    socket.on("playCard", ({ roomCode, card }) => {
      const result = playCard(roomCode, socket.id, card);

      if (result.error) {
        return socket.emit("invalidMove", result.error);
      }

      const room = getRoom(roomCode);
      const currentPlayer = room
        ? room.players.find((player) => player.id === socket.id)
        : null;

      if (currentPlayer) {
        io.to(socket.id).emit("handUpdated", {
          cards: currentPlayer.hand,
        });
      }

      io.to(roomCode).emit("cardPlayed", {
        playerId: socket.id,
        card,
        nextPlayerId: result.nextPlayerId,
      });

      if (!room || room.roundCards.length !== 4) {
        return undefined;
      }

      setTimeout(() => {
        const delayedRoom = getRoom(roomCode);
        if (!delayedRoom || delayedRoom.roundCards.length !== 4) {
          return;
        }

        const roundResult = evaluateRound(delayedRoom.roomCode);
        if (!roundResult) {
          return;
        }

        io.to(roomCode).emit("roundResult", roundResult);

        if (
          roundResult.teamScores.teamA === 7 ||
          roundResult.teamScores.teamB === 7
        ) {
          io.to(roomCode).emit("gameOver", roundResult.teamScores);
        }
      }, 2000);

      return undefined;
    });

    socket.on("disconnect", () => {
      console.log("Player disconnected:", socket.id);
    });
  });
}

module.exports = registerGameSocket;
