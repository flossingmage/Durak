const express = require("express");
const http = require("http");
const socketIo = require("socket.io");
const path = require("path");
const favicon = require("serve-favicon");

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

const PUBLIC_DIR = path.join(__dirname, "public");

app.use(favicon(path.join(PUBLIC_DIR, "favicon.ico")));
app.use(express.static(PUBLIC_DIR));
const games = new Map();

// player counts the main menu can choose from
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 6;
const MAX_PLAYERS_SMALL_DECK = 4;

// Wraps a socket handler so a bad message can't crash the whole server
function safe(handler) {
  return (...args) => {
    try {
      handler(...args);
    } catch (err) {
      console.error("Error handling socket event:", err);
    }
  };
}

function isValidCard(card) {
  return (
    card !== null &&
    typeof card === "object" &&
    typeof card.suit === "string" &&
    typeof card.rank === "number"
  );
}

function sameCard(a, b) {
  return a.rank === b.rank && a.suit === b.suit;
}

io.on("connection", (socket) => {
  socket.on(
    "joinGame",
    safe((data) => {
      // A socket can only be in one game
      if (socket.gameId) return;

      const playerName =
        String((data && data.name) || "")
          .trim()
          .slice(0, 20) || "Player";
      const requestedPlayers = Number(data && data.maxPlayers);
      const isfullDeck = Boolean(data && data.fullDeck);
      // the small 36-card deck only has enough cards for 4 players
      const playerLimit = isfullDeck ? MAX_PLAYERS : MAX_PLAYERS_SMALL_DECK;
      const maxPlayers =
        Number.isInteger(requestedPlayers) && requestedPlayers >= MIN_PLAYERS
          ? Math.min(requestedPlayers, playerLimit)
          : 3;

      let game;

      // Find a game with the same settings that hasn't started and still has space
      for (const g of games.values()) {
        if (
          !g.started &&
          g.maxPlayers === maxPlayers &&
          g.isfullDeck === isfullDeck &&
          g.players.length < g.maxPlayers
        ) {
          game = g;
          break;
        }
      }

      // If no game found, create a new one
      if (!game) {
        const gameId = `game-${Date.now().toString(36) + Math.random().toString(36).substring(2, 15)}`;
        game = new Game(gameId, maxPlayers, isfullDeck);
        games.set(gameId, game);
      }

      const player = game.playerJoin(socket, playerName);
      if (!player) return;

      socket.join(game.id);
      socket.gameId = game.id;

      socket.emit("gameJoined", {
        gameId: game.id,
        playerName: player.name,
        playerId: player.id,
      });

      console.log(
        `Player ${player.name} joined game ${game.id} game has ${game.players.length} players.`,
      );

      // If the game is now full, start it
      if (game.players.length === game.maxPlayers) {
        emitToGame(game.id, "gameReady", {
          id: game.id,
          players: game.players.map((p) => ({ id: p.id, name: p.name })),
          maxPlayers: game.maxPlayers,
        });
        game.startGame();
      } else {
        socket.emit("waitingForPlayer", { gameId: game.id });
      }
    }),
  );

  // socket.id is used instead of an id sent by the client, so players can't pretend to be someone else
  socket.on(
    "attack",
    safe((card) => {
      const game = games.get(socket.gameId);
      if (game && isValidCard(card)) game.playAttack(card, socket.id);
    }),
  );

  socket.on(
    "defend",
    safe((defendCard, attackCard) => {
      const game = games.get(socket.gameId);
      if (game && isValidCard(defendCard) && isValidCard(attackCard)) {
        game.playDefend(defendCard, attackCard, socket.id);
      }
    }),
  );

  socket.on(
    "endTurn",
    safe(() => {
      const game = games.get(socket.gameId);
      if (game && game.started) game.receiveEndTurnRequest(socket.id);
    }),
  );

  // Handle player disconnection: end the game and tell the other players
  socket.on(
    "disconnect",
    safe(() => {
      console.log(`Socket ${socket.id} disconnected`);
      const game = games.get(socket.gameId);
      if (!game) return;

      game.players = game.players.filter((p) => p.socket.id !== socket.id);
      if (game.started || game.players.length === 0) {
        emitToGame(game.id, "playerLeft");
        games.delete(game.id);
        console.log(`Game ${game.id} ended`);
      }
    }),
  );
});

app.get("/", (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port http://localhost:${PORT}`);
});

function emitToGame(gameId, event, ...data) {
  io.to(gameId).emit(event, ...data);
}

class Game {
  constructor(id, maxPlayers = 3, isfullDeck = false) {
    this.id = id;
    this.deck = [];
    this.players = [];
    this.maxPlayers = maxPlayers;
    this.started = false;
    this.trump = null;
    this.trumpCard = null;
    this.currentAttacker = null;
    this.currentDefender = null;
    this.cardsInPlay = [];
    this.cardsAttacking = [];
    this.attackCount = 0;
    this.maxAttacks = 6;
    this.endTurnCount = 0;
    this.isfullDeck = isfullDeck;
  }

  createDeck() {
    this.deck = [];
    const Suits = ["hearts", "diamonds", "clubs", "spades"];
    // full deck is 52 cards (2-A), the classic Durak deck is 36 cards (6-A)
    const Ranks = this.isfullDeck
      ? [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
      : [6, 7, 8, 9, 10, 11, 12, 13, 14];

    for (const Suit of Suits) {
      for (const Rank of Ranks) {
        this.deck.push({
          suit: Suit,
          rank: Rank,
          img: `cards/${Suit}_${Rank}.png`,
        });
      }
    }
  }

  shuffleDeck() {
    for (let i = this.deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.deck[i], this.deck[j]] = [this.deck[j], this.deck[i]];
    }
  }

  // Draw from the front so the last card in the deck (the trump) is drawn last
  drawCard() {
    return this.deck.shift();
  }

  dealCards() {
    for (const player of this.players) {
      while (player.hand.length < 6 && this.deck.length > 0) {
        player.hand.push(this.drawCard());
      }
      console.log(`Dealt cards to player ${player.name}:`, player.hand);
    }
    this.players.forEach((p) => emitToGame(this.id, "cardCount", p.id, p.hand.length));
  }

  // The last card in the deck decides the trump suit. It is the last card to be drawn.
  getTrump() {
    this.trumpCard = this.deck[this.deck.length - 1];
    this.trump = this.trumpCard.suit;
    console.log(`Trump suit is ${this.trump}`);
  }

  getPlayerBySocketId(socketId) {
    return this.players.find((player) => player.socket.id === socketId);
  }

  playerHasCard(player, card) {
    return player.hand.some((c) => sameCard(c, card));
  }

  // Removes the card from the player's hand and returns the server's copy of it
  removeFromHand(player, card) {
    const i = player.hand.findIndex((c) => sameCard(c, card));
    return player.hand.splice(i, 1)[0];
  }

  // adds player if there is space and the game hasn't started
  playerJoin(socket, playerName) {
    if (!this.started && this.players.length < this.maxPlayers) {
      const player = {
        socket: socket,
        name: playerName,
        hand: [],
        id: this.players.length,
        endTurnRequested: false,
      };
      this.players.push(player);
      console.log(`Player ${playerName} joined game ${this.id}`);
      return player;
    }
    return null;
  }

  // sends the players their hands
  sendHands() {
    console.log("sending hand");
    this.players.forEach((player) => {
      player.socket.emit("getHand", player.hand);
    });
  }

  canAttack(card, player) {
    if (player === this.currentDefender) return false;
    if (!this.playerHasCard(player, card)) return false;

    // Max 6 attacks per round, and never more unbeaten cards than the defender can answer
    if (this.attackCount >= this.maxAttacks) return false;
    if (this.cardsAttacking.length >= this.currentDefender.hand.length) {
      return false;
    }

    // if first attack only the attacker can play
    if (this.cardsInPlay.length === 0) {
      return player === this.currentAttacker;
    }

    // rank must be in play
    return this.cardsInPlay.some((c) => c.rank === card.rank);
  }

  canDefend(defendCard, attackCard, player) {
    if (player !== this.currentDefender) return false;
    if (!this.playerHasCard(player, defendCard)) return false;

    // the attack card must still be on the table and not beaten yet
    if (!this.cardsAttacking.some((c) => sameCard(c, attackCard))) {
      return false;
    }

    if (
      defendCard.suit === attackCard.suit &&
      defendCard.rank > attackCard.rank
    ) {
      return true;
    }
    return defendCard.suit === this.trump && attackCard.suit !== this.trump;
  }

  playAttack(card, playerSocketId) {
    const player = this.getPlayerBySocketId(playerSocketId);
    if (!player || !this.canAttack(card, player)) return;

    const played = this.removeFromHand(player, card);
    player.socket.emit("canPlay", played);

    this.cardsInPlay.push(played);
    this.cardsAttacking.push(played);
    this.attackCount++;
    emitToGame(this.id, "attackPlayed", played);
    emitToGame(this.id, "cardCount", player.id, player.hand.length);
  }

  playDefend(defendCard, attackCard, playerSocketId) {
    const player = this.getPlayerBySocketId(playerSocketId);
    if (!player || !this.canDefend(defendCard, attackCard, player)) return;

    const played = this.removeFromHand(player, defendCard);
    player.socket.emit("canPlay", played);

    this.cardsInPlay.push(played);

    const i = this.cardsAttacking.findIndex((c) => sameCard(c, attackCard));
    const beaten = this.cardsAttacking.splice(i, 1)[0];

    emitToGame(this.id, "defendPlayed", played, beaten);
    emitToGame(this.id, "cardCount", player.id, player.hand.length);

    // defender has used all their cards, end the turn
    if (player.hand.length === 0) this.endTurn();
  }

  defenderPickedUp() {
    this.cardsInPlay.forEach((card) => {
      this.currentDefender.hand.push(card);
    });
  }

  endTurn() {
    console.log("Ending turn");
    this.endTurnCount = 0;
    this.players.forEach((player) => (player.endTurnRequested = false));

    if (this.cardsAttacking.length > 0) {
      this.defenderPickedUp();
    }

    // save the index incase the deffender won.
    const currentDefenderIndex = this.players.indexOf(this.currentDefender);

    this.players.forEach((player) => {
      if (this.checkIfPlayerWon(player)) this.playerWon(player);
    });

    if (this.checkIfGameOver()) return;

    // makes sure the defender isn't out
    if (
      !this.checkIfPlayerWon(this.currentDefender) &&
      this.cardsAttacking.length === 0
    ) {
      this.currentAttacker = this.currentDefender;
    } else {
      const nextAttackerIndex =
        (currentDefenderIndex + 1) % this.players.length;
      this.currentAttacker = this.players[nextAttackerIndex];
    }

    const nextDefenderIndex =
      (this.players.indexOf(this.currentAttacker) + 1) % this.players.length;
    this.currentDefender = this.players[nextDefenderIndex];

    this.dealCards();
    this.sendHands();

    emitToGame(this.id, "turnEnded", {
      attackerId: this.currentAttacker.id,
      defenderId: this.currentDefender.id,
    });

    this.cardsInPlay = [];
    this.cardsAttacking = [];
    this.attackCount = 0;
  }

  checkIfPlayerWon(player) {
    return this.deck.length === 0 && player.hand.length === 0;
  }

  playerWon(player) {
    emitToGame(this.id, "playerWon", player.id);
    this.players = this.players.filter((p) => p !== player);
  }

  checkIfGameOver() {
    if (this.players.length < 2) {
      if (this.players.length === 1) {
        emitToGame(this.id, "gameOver", this.players[0].id);
      } else {
        emitToGame(this.id, "gameOver", null);
      }
      games.delete(this.id);
      console.log(`Game ${this.id} ended`);
      return true;
    }
    return false;
  }

  receiveEndTurnRequest(playerSocketId) {
    const player = this.getPlayerBySocketId(playerSocketId);

    if (!player || player.endTurnRequested || this.attackCount == 0) return;

    player.endTurnRequested = true;
    this.endTurnCount++;
    emitToGame(this.id, "endTurnRequested", player.id);

    if (this.endTurnCount === this.players.length) {
      this.endTurn();
    }
  }

  // select the first attacker by who has the lowest trump card. selects the defender as the person next to attacker.
  sendFirstAttackAndDefender() {
    let cardLowest = null;
    for (const player of this.players) {
      for (const card of player.hand) {
        if (card.suit === this.trump) {
          if (!cardLowest || card.rank < cardLowest.rank) {
            cardLowest = card;
            this.currentAttacker = player;
          }
        }
      }
    }
    if (!this.currentAttacker) {
      return this.startGame();
    }
    this.currentAttacker.socket.emit("attacker");
    const defenderIndex =
      (this.players.indexOf(this.currentAttacker) + 1) % this.players.length;
    this.currentDefender = this.players[defenderIndex];
    this.currentDefender.socket.emit("defender");

    // this is here to make sure attaker/defender are set and donesnt need a reshuffle
    this.sendHands();
  }

  startGame() {
    this.started = true;
    this.players.forEach((player) => {
      player.hand = [];
      player.endTurnRequested = false;
    });
    this.createDeck();
    this.shuffleDeck();
    this.getTrump();
    this.dealCards();
    this.sendFirstAttackAndDefender();

    emitToGame(this.id, "trump", this.trumpCard);
  }
}

module.exports = app;
