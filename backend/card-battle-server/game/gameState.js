const { GAME_STATES } = require("../config/constants");

function createTeamScores() {
  return {
    teamA: 0,
    teamB: 0,
  };
}

function createRoomState(roomCode, hostId) {
  return {
    roomCode,
    hostId,
    players: [],
    gameState: GAME_STATES.WAITING,
    tossWinnerTeam: null,
    tossCaptainId: null,
    tossChoice: null,
    tossResult: null,
    sirSuit: null,
    sirDeclarerId: null,
    deck: [],
    currentTurnIndex: 0,
    currentRoundCards: [],
    roundCards: [],
    roundNumber: 1,
    roundSuit: null,
    pendingRoundResolution: false,
    teamScores: createTeamScores(),
  };
}

module.exports = {
  createRoomState,
  createTeamScores,
};
