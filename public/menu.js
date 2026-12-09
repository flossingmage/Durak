// main menu: pick a name, how many players and which deck, then go to the game page
document.addEventListener("DOMContentLoaded", () => {
  const nameInput = document.querySelector(".name-input");
  const playersSelect = document.querySelector(".players-select");
  // unchecked (the default) means the small 36-card deck
  const fullDeckCheck = document.querySelector(".full-deck-check");

  // remember the last name and player count used
  nameInput.value = localStorage.getItem("durakName") || "";
  const savedPlayers = localStorage.getItem("durakPlayers");
  if (savedPlayers) playersSelect.value = savedPlayers;

  // the small deck only allows up to 4 players, so 5 and 6 need the full deck
  const MAX_PLAYERS_SMALL_DECK = 4;
  function updatePlayerOptions() {
    const limit = fullDeckCheck.checked ? Infinity : MAX_PLAYERS_SMALL_DECK;
    for (const option of playersSelect.options) {
      option.disabled = Number(option.value) > limit;
    }
    if (Number(playersSelect.value) > limit) {
      playersSelect.value = String(MAX_PLAYERS_SMALL_DECK);
    }
  }
  fullDeckCheck.addEventListener("change", updatePlayerOptions);
  updatePlayerOptions();

  document.querySelector(".menu-box").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = nameInput.value.trim() || "Player";
    const maxPlayers = Number(playersSelect.value);
    const fullDeck = fullDeckCheck.checked;

    localStorage.setItem("durakName", name);
    localStorage.setItem("durakPlayers", String(maxPlayers));

    // the game page reads these settings and joins a game with them
    sessionStorage.setItem(
      "durakJoin",
      JSON.stringify({ name, maxPlayers, fullDeck }),
    );
    location.href = "/game.html";
  });
});
