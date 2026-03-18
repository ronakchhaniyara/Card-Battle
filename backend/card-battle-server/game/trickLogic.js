function compareCards(candidateCard, currentWinningCard, roundSuit, sirSuit) {
  const candidateIsSir = candidateCard.suit === sirSuit;
  const winnerIsSir = currentWinningCard.suit === sirSuit;

  if (candidateIsSir && !winnerIsSir) {
    return true;
  }

  if (candidateIsSir && winnerIsSir) {
    return candidateCard.value > currentWinningCard.value;
  }

  if (winnerIsSir) {
    return false;
  }

  const candidateFollowsRound = candidateCard.suit === roundSuit;
  const winnerFollowsRound = currentWinningCard.suit === roundSuit;

  if (candidateFollowsRound && !winnerFollowsRound) {
    return true;
  }

  if (!candidateFollowsRound) {
    return false;
  }

  return candidateCard.value > currentWinningCard.value;
}

function getWinningCard(roundCards, roundSuit, sirSuit) {
  if (!Array.isArray(roundCards) || roundCards.length === 0) {
    return null;
  }

  return roundCards.reduce((winningCard, candidateCard) => {
    if (compareCards(candidateCard, winningCard, roundSuit, sirSuit)) {
      return candidateCard;
    }

    return winningCard;
  });
}

module.exports = {
  getWinningCard,
};
