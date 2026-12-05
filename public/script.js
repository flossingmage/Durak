const socket = io();

let currentGame;
let myPlayerId;
let selectedCard = null;
let endTurnRequested = false;

const Hand = new Map();
const AttackCards = new Map();

let message;
let handDiv;
let attackDiv;
let trumpDiv;

// Wait for the DOM to load before querying elements
document.addEventListener("DOMContentLoaded", () => {
  message = document.querySelector(".message");
  handDiv = document.querySelector(".hand");
  attackDiv = document.querySelector(".attack");
  trumpDiv = document.querySelector(".trump");

  // clicking the trump card asks the server to end the turn
  trumpDiv.addEventListener("click", () => {
    socket.emit("endTurn");
  });
});

socket.on("connect", () => {
  console.log("Connected to server");
  console.log("My socket ID:", socket.id);

  socket.emit("joinGame", "Kevin");
});

socket.on("gameJoined", (data) => {
  currentGame = data.gameId;
  myPlayerId = data.playerId;
  console.log(`Joined game: ${currentGame}`);
});

socket.on("endTurnRequested", (playerId) => {
  if (playerId === myPlayerId) {
    endTurnRequested = true;
  }
  message.textContent = endTurnRequested
    ? "Waiting for the other players to end the turn"
    : "The other players wants to end the turn";
});

// clear the table and show the new roles
socket.on("turnEnded", ({ attackerId, defenderId }) => {
  endTurnRequested = false;
  attackDiv.innerHTML = "";
  AttackCards.clear();
  if (myPlayerId === attackerId) {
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

socket.on("disconnect", () => {
  console.log("Disconnected from server");
});

socket.on("playerLeft", () => {
  message.textContent = "The other player left. Refresh to start a new game.";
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
  if (!selectedCard || !Hand.has(selectedCard)) return;
  socket.emit(
    "defend",
    Hand.get(selectedCard),
    AttackCards.get(e.currentTarget),
  );
}
