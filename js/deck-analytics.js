(function () {
  "use strict";
  var U = window.APP_UTILS, R = window.APP_RENDER;

  var playerSelect = document.getElementById("deck-player-select");
  var deckSelect = document.getElementById("deck-select");
  var content = document.getElementById("deck-analytics-content");

  var APP_DATA = null;
  var partsById = {};
  var buildsById = {};

  // Deck Records already carries a deck_name joined in by the Sheet side
  // (see DeckNaming.gs/readDecksLookup_ + StatsEngine.computeDeckRecords).
  // Per Skyler's decision (Nov 2026), a deck that's been played but never
  // named through the "Name a Deck" tool is hidden from this picker
  // entirely rather than shown with a placeholder name - this filter is
  // the one place that rule is enforced.
  function namedDecksForPlayer(playerId) {
    return (APP_DATA.deckRecords || []).filter(function (d) {
      return d.playerId === playerId && String(d.deckName || "").trim() && d.deckBuildIds.length === 3;
    });
  }

  function populatePlayerSelect() {
    var playersWithNamedDecks = {};
    (APP_DATA.deckRecords || []).forEach(function (d) {
      if (String(d.deckName || "").trim() && d.deckBuildIds.length === 3) playersWithNamedDecks[d.playerId] = true;
    });
    var players = (APP_DATA.players || [])
      .filter(function (p) { return playersWithNamedDecks[p.playerId]; })
      .sort(function (a, b) { return a.displayName.localeCompare(b.displayName); });

    playerSelect.innerHTML = '<option value="">Select a player…</option>' +
      players.map(function (p) { return '<option value="' + U.esc(p.playerId) + '">' + U.esc(p.displayName) + "</option>"; }).join("");

    if (!players.length) {
      content.innerHTML = R.emptyBlock("No named decks yet", "Decks are named via the GBL Live Match menu's \"Name a Deck\" tool on the Master sheet. Once a deck has been named, it'll show up here.");
    } else {
      content.innerHTML = R.emptyBlock("Pick a player to see their decks", "Then choose one of their named 3-build decks.");
    }
  }

  function populateDeckSelect(playerId) {
    var decks = namedDecksForPlayer(playerId).sort(function (a, b) { return b.matchesPlayed - a.matchesPlayed; });
    if (!decks.length) {
      deckSelect.innerHTML = '<option value="">No named decks for this player</option>';
      deckSelect.disabled = true;
      content.innerHTML = R.emptyBlock("No named decks for this player yet");
      return;
    }
    deckSelect.disabled = false;
    deckSelect.innerHTML = '<option value="">Select a deck…</option>' +
      decks.map(function (d) {
        return '<option value="' + U.esc(d.deckId) + '">' + U.esc(d.deckName) + " (" + d.matchesPlayed + " match" + (d.matchesPlayed === 1 ? "" : "es") + ")</option>";
      }).join("");
    content.innerHTML = R.emptyBlock("Pick a deck to see its breakdown");
  }

  function beybladeCardHTML(buildId) {
    var build = buildsById[buildId];
    var slots = R.buildSlotsBreakdown(build, partsById);
    var bladeSlot = slots.filter(function (s) { return String(s.role || "").toLowerCase() === "blade"; })[0];
    var otherSlots = slots.filter(function (s) { return String(s.role || "").toLowerCase() !== "blade"; });

    var img = bladeSlot && bladeSlot.imageUrl
      ? '<img class="beyblade-img" src="' + U.esc(bladeSlot.imageUrl) + '" alt="" loading="lazy" onerror="this.outerHTML=\'<div class=&quot;beyblade-img-placeholder&quot;>No image</div>\'">'
      : '<div class="beyblade-img-placeholder">No image</div>';

    var bladeName = bladeSlot ? bladeSlot.label : (build ? "Unlisted Build" : "Unlisted Build");
    var nickname = build && build.nickname ? '<div style="color:var(--text-faint);font-size:0.78rem;margin-bottom:8px;">' + U.esc(build.nickname) + "</div>" : "";

    var partsHTML = otherSlots.map(function (s) {
      return '<div><span class="role">' + U.esc(s.role || "") + "</span>" + U.esc(s.label) + "</div>";
    }).join("");

    return '<div class="beyblade-card">' + img +
      '<div class="beyblade-name">' + U.esc(bladeName) + "</div>" + nickname +
      '<div class="beyblade-parts">' + partsHTML + "</div>" +
      "</div>";
  }

  // A named deck can optionally have a poster/card image added via the
  // Master sheet's "Name a Deck" tool (deck_image_url). When present, it's
  // the deck's main visual identifier at the top of the page - the 3
  // individual Beyblade cards still render below it as supporting detail.
  // When absent, the 3-card grid alone remains the main identifier, same
  // as before this existed.
  function deckPosterHTML(deck) {
    if (!deck.deckImageUrl) return "";
    return '<div class="deck-poster-wrap" style="margin-bottom:18px;">' +
      '<img class="deck-poster-img" src="' + U.esc(deck.deckImageUrl) + '" alt="' + U.esc(deck.deckName) + ' poster" loading="lazy" ' +
      'onerror="this.closest(\'.deck-poster-wrap\').remove();">' +
      "</div>";
  }

  function statCardHTML(label, value, sub) {
    return '<div class="stat-card"><div class="label">' + U.esc(label) + '</div><div class="value">' + value + "</div>" +
      (sub ? '<div class="sub">' + sub + "</div>" : "") + "</div>";
  }

  function renderDeck(deckId) {
    var deck = (APP_DATA.deckRecords || []).filter(function (d) { return d.deckId === deckId; })[0];
    if (!deck) { content.innerHTML = R.emptyBlock("Deck not found"); return; }

    var player = (APP_DATA.players || []).filter(function (p) { return p.playerId === deck.playerId; })[0];
    var sampleNote = deck.insufficientSample
      ? '<p class="section-sub" style="margin-top:0;">Small sample size — ' + deck.matchesPlayed + ' match' + (deck.matchesPlayed === 1 ? "" : "es") + ' played with this exact deck so far. Treat these numbers as early signal, not a settled read.</p>'
      : "";

    var cards = deck.deckBuildIds.map(beybladeCardHTML).join("");
    var poster = deckPosterHTML(deck);

    var winPctDisplay = (deck.winRate * 100).toFixed(0) + "%";
    var netRatingStyle = "color:" + R.netRatingColor(deck.deckNetRating) + ";font-weight:700;";

    var html = '<div style="margin-bottom:18px;">' +
      '<div class="eyebrow">' + (player ? U.esc(player.displayName) : "") + "'s Deck</div>" +
      '<h2 class="section-title" style="margin-bottom:4px;">' + U.esc(deck.deckName) + "</h2>" +
      "</div>" +
      sampleNote +
      poster +
      '<div class="grid grid-3" style="margin-bottom:20px;">' + cards + "</div>" +
      '<h2 class="section-title">Deck Performance</h2>' +
      '<div class="grid grid-4">' +
      statCardHTML("Record", deck.wins + "-" + deck.losses, deck.matchesPlayed + " matches played") +
      statCardHTML("Win Rate", winPctDisplay) +
      statCardHTML("Deck Net Rating", '<span style="' + netRatingStyle + '">' + deck.deckNetRating.toFixed(2) + "</span>", "points per battle, for minus against") +
      statCardHTML("Points For / Against", deck.pointsFor + " / " + deck.pointsAgainst) +
      "</div>" +
      '<p class="section-sub" style="margin-top:18px;">These numbers reflect how this exact 3-build deck performs as a <em>team</em> across completed matches — a deck can win more matches than any one of its builds wins individually, by taking on tough individual matchups and still coming out ahead overall. See the <a href="builds.html" style="color:var(--arc-bright)">Builds</a> page for how each Beyblade performs on its own.</p>';

    content.innerHTML = html;
  }

  playerSelect.addEventListener("change", function () {
    var playerId = playerSelect.value;
    if (!playerId) {
      deckSelect.innerHTML = '<option value="">Select a deck…</option>';
      deckSelect.disabled = true;
      content.innerHTML = R.emptyBlock("Pick a player to see their decks");
      return;
    }
    populateDeckSelect(playerId);
  });

  deckSelect.addEventListener("change", function () {
    if (!deckSelect.value) { content.innerHTML = R.emptyBlock("Pick a deck to see its breakdown"); return; }
    renderDeck(deckSelect.value);
  });

  window.APP_DATA.loadAppData().then(function (data) {
    if (!data.meta.deckRecords.ok) { content.innerHTML = R.errorBlock(data.meta.deckRecords.error, "feed_deck_records"); return; }
    APP_DATA = data;
    (data.parts || []).forEach(function (p) { partsById[p.partId] = p; });
    (data.builds || []).forEach(function (b) { buildsById[b.buildId] = b; });
    populatePlayerSelect();
  }).catch(function (err) {
    content.innerHTML = R.errorBlock(err && err.code, "a data feed");
  });
})();
