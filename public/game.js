const socket = io();

let currentGame;
let myPlayerId;
let selectedCard = null;
let endTurnRequested = false;
let iAmOut = false; // true once I've emptied my hand and left the game
let gameIsOver = false;

// player id -> name, filled in when the game starts
const PlayerNames = new Map();
// player id -> element showing how many cards that opponent holds
const OpponentRows = new Map();

const Hand = new Map();
const AttackCards = new Map();

let message;
let handDiv;
let attackDiv;
let trumpDiv;
let statusDiv;
let opponentsDiv;
let gameOverDiv;
let gameOverText;

// Wait for the DOM to load before querying elements
document.addEventListener("DOMContentLoaded", () => {
  message = document.querySelector(".message");
  handDiv = document.querySelector(".hand");
  attackDiv = document.querySelector(".attack");
  trumpDiv = document.querySelector(".trump");
  statusDiv = document.querySelector(".status");
  opponentsDiv = document.querySelector(".opponents");
  gameOverDiv = document.querySelector(".game-over");
  gameOverText = document.querySelector(".game-over-text");

  document.querySelector(".play-again").addEventListener("click", () => {
    location.href = "/";
  });

  // asks the server to end the turn (everyone has to agree)
  document.querySelector(".end-turn").addEventListener("click", () => {
    if (iAmOut || gameIsOver) return;
    socket.emit("endTurn");
  });
});

// settings chosen on the menu page. Without them (e.g. after a refresh) go back to the menu.
const joinSettings = JSON.parse(sessionStorage.getItem("durakJoin") || "null");
sessionStorage.removeItem("durakJoin");
if (!joinSettings) location.replace("/");

let joined = false;
socket.on("connect", () => {
  console.log("Connected to server");
  console.log("My socket ID:", socket.id);
  // only join once, a reconnect gets a new socket that isn't in our game
  if (joinSettings && !joined) {
    joined = true;
    socket.emit("joinGame", joinSettings);
  }
});

socket.on("gameJoined", (data) => {
  currentGame = data.gameId;
  myPlayerId = data.playerId;
  console.log(`Joined game: ${currentGame}`);
});

socket.on("endTurnRequested", (playerId) => {
  if (gameIsOver || iAmOut) return;
  if (playerId === myPlayerId) {
    endTurnRequested = true;
  }
  message.textContent = endTurnRequested
    ? "Waiting for the other players to end the turn"
    : "The other players wants to end the turn";
});

// clear the table and show the new roles
socket.on("turnEnded", ({ attackerId, defenderId }) => {
  if (gameIsOver) return;
  endTurnRequested = false;
  attackDiv.innerHTML = "";
  AttackCards.clear();
  if (iAmOut) {
    message.textContent = "You're out! Watching the rest of the game...";
  } else if (myPlayerId === attackerId) {
    message.textContent = "You are the Attacker";
  } else if (myPlayerId === defenderId) {
    message.textContent = "You are the Defender";
  } else {
    message.textContent = "";
  }
});

socket.on("waitingForPlayer", (data) => {
  message.textContent = `Waiting for players to join game: ${data.gameId}`;
  console.log(`Waiting for players to join game: ${data.gameId}`);
});

socket.on("gameReady", (game) => {
  console.log(`Game ${game.id} is ready with players:`, game.players);
  PlayerNames.clear();
  game.players.forEach((p) => PlayerNames.set(p.id, p.name));
  buildOpponentRows(game.players);
  // the attacker and defender get their own message right after this
  message.textContent = "The game has started";
});

// one row per other player: their name and how many cards they hold
function buildOpponentRows(players) {
  opponentsDiv.innerHTML = "";
  OpponentRows.clear();
  players.forEach((p) => {
    if (p.id === myPlayerId) return;
    const row = document.createElement("div");
    row.className = "opponent";

    const name = document.createElement("span");
    name.className = "opponent-name";
    name.textContent = p.name;

    const count = document.createElement("span");
    count.className = "opponent-count";
    count.textContent = "0";

    row.append(name, count);
    opponentsDiv.appendChild(row);
    OpponentRows.set(p.id, row);
  });
}

socket.on("cardCount", (playerId, count) => {
  const row = OpponentRows.get(playerId);
  if (!row) return; // it's me, my own hand is already shown
  row.querySelector(".opponent-count").textContent = count;
  row.title = `${getPlayerName(playerId)} has ${count} card${count === 1 ? "" : "s"}`;
});

socket.on("trump", (card) => {
  trumpDiv.innerHTML = "";
  trumpDiv.appendChild(createCardElement(card));
});

socket.on("getHand", (hand) => {
  console.log("your hand is", hand);
  handDiv.innerHTML = "";
  Hand.clear();
  selectedCard = null;
  hand.forEach((card) => {
    const cardDiv = createCardElement(card);
    cardDiv.addEventListener("click", playAttackCard);
    handDiv.appendChild(cardDiv);

    Hand.set(cardDiv, card);
  });
});

socket.on("attacker", () => {
  message.textContent = "You are the Attacker";
  console.log("You are the Attacker");
});

socket.on("defender", () => {
  message.textContent = "You are the Defender";
  console.log("You are the Defender");
});

// Each attack card sits in its own wrapper so a defend card can be placed on top of it
socket.on("attackPlayed", (card) => {
  console.log("Card played:", card);
  const pair = document.createElement("div");
  pair.className = "pair";

  const cardDiv = createCardElement(card);
  cardDiv.className += " attack-card";
  pair.appendChild(cardDiv);

  pair.addEventListener("click", playDefendCard);
  attackDiv.appendChild(pair);
  AttackCards.set(pair, card);
});

// a player emptied their hand after the deck ran out, so they are safe
socket.on("playerWon", (playerId) => {
  if (playerId === myPlayerId) {
    iAmOut = true;
    handDiv.innerHTML = "";
    Hand.clear();
    selectedCard = null;
    message.textContent = "You're out! Watching the rest of the game...";
    addStatus("You got rid of all your cards!");
  } else {
    const row = OpponentRows.get(playerId);
    if (row) {
      row.classList.add("out");
      row.querySelector(".opponent-count").textContent = "0";
    }
    addStatus(`${getPlayerName(playerId)} got rid of all their cards!`);
  }
});

// the last player left holding cards is the Durak (the loser)
socket.on("gameOver", (loserId) => {
  gameIsOver = true;
  selectedCard = null;

  // null means the last players ran out of cards at the same time
  if (loserId === null) {
    gameOverText.textContent = "Game over! It's a tie, nobody is the Durak.";
  } else if (loserId === myPlayerId) {
    gameOverText.textContent = "Game over! You are the Durak.";
  } else {
    gameOverText.textContent = `Game over! ${getPlayerName(loserId)} is the Durak. You win!`;
  }
  message.textContent = "Game over";
  gameOverDiv.classList.remove("hidden");
});

socket.on("disconnect", () => {
  console.log("Disconnected from server");
});

socket.on("playerLeft", () => {
  if (gameIsOver) return;
  message.textContent = "The other player left. Refresh to go back to the menu.";
});

// The server accepted our card, so remove it from our hand
socket.on("canPlay", (card) => {
  for (const [cardDiv, storedCard] of Hand.entries()) {
    if (storedCard.rank === card.rank && storedCard.suit === card.suit) {
      Hand.delete(cardDiv);
      cardDiv.remove();
      if (selectedCard === cardDiv) selectedCard = null;
      break;
    }
  }
});

socket.on("defendPlayed", (defendCard, attackCard) => {
  console.log("Defend card played:", defendCard, "against", attackCard);
  const entry = [...AttackCards].find(
    ([, value]) =>
      value.rank === attackCard.rank && value.suit === attackCard.suit,
  );
  if (!entry) return;

  const pair = entry[0];
  pair.removeEventListener("click", playDefendCard);
  AttackCards.delete(pair);

  const cardDiv = createCardElement(defendCard);
  cardDiv.className += " defend-card";
  pair.appendChild(cardDiv);
});

function getPlayerName(playerId) {
  return PlayerNames.get(playerId) || `Player ${playerId + 1}`;
}

function addStatus(text) {
  const line = document.createElement("div");
  line.textContent = text;
  statusDiv.appendChild(line);
}

// create a card element and return it
function createCardElement(card) {
  const cardDiv = document.createElement("img");
  cardDiv.src = card.img;
  cardDiv.width = 121;
  cardDiv.height = 170;
  cardDiv.className = "card";
  return cardDiv;
}

// first click selects a card, clicking it again plays it as an attack
function playAttackCard(e) {
  if (iAmOut || gameIsOver) return;
  const cardDiv = e.currentTarget;
  if (cardDiv === selectedCard) {
    socket.emit("attack", Hand.get(cardDiv));
  } else {
    if (selectedCard) selectedCard.classList.remove("selected");
    selectedCard = cardDiv;
    cardDiv.classList.add("selected");
  }
}

// select a card from your hand, then click an attack card to beat it
function playDefendCard(e) {
  if (iAmOut || gameIsOver) return;
  if (!selectedCard || !Hand.has(selectedCard)) return;
  socket.emit(
    "defend",
    Hand.get(selectedCard),
    AttackCards.get(e.currentTarget),
  );
}
