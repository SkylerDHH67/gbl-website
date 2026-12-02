/* =========================================================
   GLOBAL BLADE LEAGUE — Rivalries page
   Sourced entirely from feed_head_to_head (data.headToHead, shape
   {playerX, playerY, xWins, yWins, matches}) plus feed_matches for
   the "last met" line on each row. No Sheet schema changes needed -
   both feeds are already loaded site-wide via data.js.
   ========================================================= */
(function () {
  "use strict";
  var U = window.APP_UTILS, R = window.APP_RENDER;
  var sortMode = "matches";
  var playerFilterId = "";

  // Builds an enriched rivalry row per head-to-head pair: who leads,
  // by how much, and - if feed_matches is available - when they last
  // played and who won that meeting. Falls back gracefully with no
  // "last met" line if feed_matches didn't load.
  function enrichRivalries_(data) {
    var lastMeetingByPair = {};
    if (data.meta.matches.ok) {
      data.matches.filter(function (m) { return m.status === "COMPLETE" && m.date; }).forEach(function (m) {
        var key = [m.playerAId, m.playerBId].sort().join("::");
        var t = new Date(m.date).getTime();
        if (isNaN(t)) return;
        if (!lastMeetingByPair[key] || t > lastMeetingByPair[key].t) {
          lastMeetingByPair[key] = { t: t, date: m.date, winnerPlayerId: m.winnerPlayerId };
        }
      });
    }

    return data.headToHead.filter(function (h) { return h.matches > 0; }).map(function (h) {
      var leaderIsX = h.xWins >= h.yWins;
      var leaderWins = leaderIsX ? h.xWins : h.yWins;
      var trailerWins = leaderIsX ? h.yWins : h.xWins;
      var margin = leaderWins - trailerWins;
      var key = [h.playerX, h.playerY].sort().join("::");
      var lastMeeting = lastMeetingByPair[key] || null;
      return {
        playerX: h.playerX, playerY: h.playerY, xWins: h.xWins, yWins: h.yWins, matches: h.matches,
        leaderId: leaderIsX ? h.playerX : h.playerY, margin: margin,
        closeness: h.matches - margin, // higher = closer series
        lastMeeting: lastMeeting
      };
    });
  }

  function sortRivalries_(rows) {
    var sorted = rows.slice();
    if (sortMode === "lopsided") {
      // Absolute win-gap, not a ratio - a 1-0 "series" would otherwise
      // read as more lopsided (100%) than a real 8-2 series (60%),
      // which is the exact tiny-sample distortion this site's stats
      // deliberately avoid everywhere else (Builds page, Trend, etc.).
      sorted.sort(function (a, b) { return b.margin - a.margin || b.matches - a.matches; });
    } else if (sortMode === "closest") {
      sorted.sort(function (a, b) { return b.closeness - a.closeness || b.matches - a.matches; });
    } else {
      sorted.sort(function (a, b) { return b.matches - a.matches || b.margin - a.margin; });
    }
    return sorted;
  }

  function featuredHTML_(top, lookup) {
    if (!top) return R.emptyBlock("No rivalries yet", "This fills in once two players have met more than once.");
    var x = lookup(top.playerX), y = lookup(top.playerY);
    var leader = lookup(top.leaderId);
    return '<div class="panel" style="text-align:center;padding:28px 16px;">' +
      '<div class="eyebrow gold">The League’s Biggest Rivalry</div>' +
      '<div style="display:flex;align-items:center;justify-content:center;gap:22px;flex-wrap:wrap;margin-top:10px;">' +
        '<a href="player.html?id=' + encodeURIComponent(x.playerId) + '" style="display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;">' + R.playerLogoHTML(x) + '<span style="font-weight:700;font-size:1.05rem;">' + U.esc(x.displayName) + '</span></a>' +
        '<div style="font-family:var(--data);font-size:2rem;font-weight:700;">' + top.xWins + ' – ' + top.yWins + '</div>' +
        '<a href="player.html?id=' + encodeURIComponent(top.playerY) + '" style="display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;">' + R.playerLogoHTML(y) + '<span style="font-weight:700;font-size:1.05rem;">' + U.esc(y.displayName) + '</span></a>' +
      '</div>' +
      '<p class="section-sub" style="margin-top:14px;">' + top.matches + ' total meetings — ' + U.esc(leader.displayName) + ' leads the series.' + "</p>" +
      '</div>';
  }

  function rowLastMeetingHTML_(row, lookup) {
    if (!row.lastMeeting) return "";
    var winner = row.lastMeeting.winnerPlayerId ? lookup(row.lastMeeting.winnerPlayerId) : null;
    return '<div style="color:var(--text-faint);font-size:0.78rem;margin-top:2px;">Last met ' + U.esc(U.fmtDateShort(row.lastMeeting.date)) +
      (winner ? ' — ' + U.esc(winner.displayName) + ' won' : '') + '</div>';
  }

  function render(data, lookup) {
    var el = document.getElementById("rivalries-table");
    if (!data.meta.headToHead.ok) { el.innerHTML = R.errorBlock(data.meta.headToHead.error, "feed_head_to_head"); return; }

    var all = enrichRivalries_(data);
    if (playerFilterId) {
      all = all.filter(function (r) { return r.playerX === playerFilterId || r.playerY === playerFilterId; });
    }
    if (!all.length) {
      el.innerHTML = R.emptyBlock("No rivalries to show", playerFilterId ? "This player hasn't faced any one opponent more than once yet." : "This fills in once two players have met more than once.");
      return;
    }

    var sorted = sortRivalries_(all);
    el.innerHTML = '<div class="table-wrap"><table class="data-table"><thead><tr><th>Matchup</th><th class="num">Record</th><th class="num">Meetings</th><th>Edge</th></tr></thead><tbody>' +
      sorted.map(function (r) {
        var x = lookup(r.playerX), y = lookup(r.playerY);
        var leader = lookup(r.leaderId);
        var edgeLabel = r.margin === 0 ? "Even series" : U.esc(leader.displayName) + " +" + r.margin;
        return '<tr>' +
          '<td><span class="matchup-faces">' + R.playerLogoHTML(x) +
            '<span><a href="player.html?id=' + encodeURIComponent(x.playerId) + '">' + U.esc(x.displayName) + '</a> <span style="color:var(--text-faint)">vs</span> <a href="player.html?id=' + encodeURIComponent(y.playerId) + '">' + U.esc(y.displayName) + '</a></span>' +
            R.playerLogoHTML(y) + '</span>' + rowLastMeetingHTML_(r, lookup) + '</td>' +
          '<td class="num">' + r.xWins + '–' + r.yWins + '</td>' +
          '<td class="num">' + r.matches + '</td>' +
          '<td>' + (r.margin === 0 ? '<span class="badge">' + edgeLabel + '</span>' : '<span class="badge win">' + edgeLabel + '</span>') + '</td>' +
          '</tr>';
      }).join("") + '</tbody></table></div>';
  }

  window.APP_DATA.loadAppData().then(function (data) {
    var lookup = R.playerLookup(data.players);
    if (!data.meta.headToHead.ok) {
      document.getElementById("rivalry-featured").innerHTML = R.errorBlock(data.meta.headToHead.error, "feed_head_to_head");
      document.getElementById("rivalries-table").innerHTML = "";
      return;
    }

    var all = enrichRivalries_(data);
    var topOverall = sortRivalries_(all.slice())[0];
    // Featured card always shows the single most-played rivalry,
    // regardless of the table's current sort/filter - it's a fixed
    // "hall of fame" spot, not something that moves around as the
    // visitor changes the table view below it.
    var byMatches = all.slice().sort(function (a, b) { return b.matches - a.matches; })[0];
    document.getElementById("rivalry-featured").innerHTML = featuredHTML_(byMatches || topOverall, lookup);

    render(data, lookup);

    document.querySelectorAll(".filter-bar .chip[data-sort]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        document.querySelectorAll(".filter-bar .chip[data-sort]").forEach(function (b) { b.classList.remove("active"); });
        btn.classList.add("active");
        sortMode = btn.getAttribute("data-sort");
        render(data, lookup);
      });
    });

    var playerSelect = document.getElementById("rivalry-player-filter");
    data.players.slice().sort(function (a, b) { return a.displayName.localeCompare(b.displayName); }).forEach(function (p) {
      var opt = document.createElement("option");
      opt.value = p.playerId;
      opt.textContent = p.displayName;
      playerSelect.appendChild(opt);
    });
    playerSelect.addEventListener("change", function (e) {
      playerFilterId = e.target.value;
      render(data, lookup);
    });
  }).catch(function (err) {
    document.getElementById("rivalry-featured").innerHTML = R.errorBlock(err && err.code, "a data feed");
    document.getElementById("rivalries-table").innerHTML = "";
  });
})();
