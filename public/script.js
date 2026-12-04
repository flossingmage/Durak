const socket = io();

let currentGame;
let myId;
let selectedCard;

const Hand = new Map();
const AttackCards = new Map();

let message;
let handDiv;
let attatckDiv;

// Wait for the DOM to load before querying elements
document.addEventListener("DOMContentLoaded", () => {
  message = document.querySelector(".message");
  handDiv = document.querySelector(".hand");
  attatckDiv = document.querySelector(".attack");
});

socket.on("connect", () => {
  myId = socket.id;
  console.log("Connected to server");
  console.log("My socket ID:", myId);

  socket.emit("joinGame", "Kevin");
});

socket.on("gameJoined", (data) => {
  currentGame = data.gameId;
  console.log(`Joined game: ${currentGame}`);
});

socket.on("waitingForPlayer", (data) => {
  message.textContent = `Waiting for players to join game: ${data.gameId}`;
  console.log(`Waiting for players to join game: ${data.gameId}`);
});

socket.on("gameReady", (game) => {
  console.log(`Game ${game.id} is ready with players:`, game.players);
});

socket.on("getHand", (sHand) => {
  const hand = JSON.parse(sHand);
  console.log("your hand is");
  console.log(hand);
  handDiv.innerHTML = "";
  hand.forEach((card) => {
    const cardDiv = createCardElement(card);
    cardDiv.addEventListener("click", (e) => playAttackCard(e));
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

// need to add more functionality to attack card.
socket.on("attackPlayed", (card) => {
  console.log("Card played:", card);
  const cardDiv = createCardElement(card);
  cardDiv.addEventListener("click", (e) => playDefendCard(e));
  cardDiv.className += " attack-card";
  attatckDiv.appendChild(cardDiv);
  AttackCards.set(cardDiv, card);
});

socket.on("disconnect", () => {
  console.log("Disconnected from server");
});

socket.on("canPlay", (card) => {
  for (let [cardDiv, storedCard] of Hand.entries()) {
    if (storedCard.rank === card.rank && storedCard.suit === card.suit) {
      Hand.delete(cardDiv);
      cardDiv.remove();
      break;
    }
  }
});


socket.on("defendPlayed", (defendCard, attackCard) => {
console.log("Defend card played:", defendCard);
console.log("Against attack card:", attackCard);
const attackHTMLElement = [...AttackCards].find(([key, value]) =>  value.rank === attackCard.rank && value.suit === attackCard.suit)[0];
attackHTMLElement.removeEventListener("click", playDefendCard);
const cardDiv = createCardElement(defendCard);
cardDiv.className += " defend-card";
attackHTMLElement.appendChild(cardDiv);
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

// send a card off to the server
function playAttackCard(card) {
  if (card.target === selectedCard) {
    socket.emit("playCard", Hand.get(card.target), myId);
  } else {
    selectedCard = card.target;
  }
}

function playDefendCard(card) {
  console.log("card.target:", card.target);
  if (selectedCard !== null) {
    socket.emit(
      "defendCard",
      Hand.get(selectedCard),
      AttackCards.get(card.target),
      myId
    );
  }
}
