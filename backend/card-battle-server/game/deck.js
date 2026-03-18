const SUITS = ["hearts", "diamonds", "clubs", "spades"];
const RANKS = [
  { rank: "2", value: 1 },
  { rank: "3", value: 2 },
  { rank: "4", value: 3 },
  { rank: "5", value: 4 },
  { rank: "6", value: 5 },
  { rank: "7", value: 6 },
  { rank: "8", value: 7 },
  { rank: "9", value: 8 },
  { rank: "10", value: 9 },
  { rank: "J", value: 10 },
  { rank: "Q", value: 11 },
  { rank: "K", value: 12 },
  { rank: "A", value: 13 },
];

function createDeck() {
  return SUITS.flatMap((suit) =>
    RANKS.map(({ rank, value }) => ({
      suit,
      rank,
      value,
    }))
  );
}

function shuffleDeck(deck) {
  const shuffled = [...deck];

  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }

  return shuffled;
}

module.exports = {
  SUITS,
  RANKS,
  createDeck,
  shuffleDeck,
};
