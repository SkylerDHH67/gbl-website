(function () {
  "use strict";
  var U = window.APP_UTILS, R = window.APP_RENDER;
  var LOW_SAMPLE_THRESHOLD = 5; // fewer than this many uses gets a "small sample" flag rather than being presented as equivalent to a heavily-used build

  var ALL_ROWS = [];
  var filterText = "";
  var filterPlayerId = "";
  var filterBladePartId = "";
  var sortKey = "timesUsed";
  var sortDir = "desc"; // "asc" | "desc"
  var expandedBuildId = null; // only one build detail open at a time

  // Column order (per Skyler, Dec 2026): the core box-score stats - Used,
  // W-L, Win Rate, Pts For, Pts Against, Net Rating, Pts/Battle - stay
  // first and full-width since they're the ones people actually filter/
  // scan by. Clutch Rate and Opp. Quality come next. The three Volatility
  // columns go last and get a "compact" width/size via CSS (.vol-col)
  // since they're the least load-bearing for day-to-day scanning - this
  // is purely a display choice, same underlying data/sort behavior.
  var COLUMNS = [
    { key: "build", label: "Build", sortable: true, desc: "The Beyblade build - Blade / Ratchet / Bit combo." },
    { key: "player", label: "Player", sortable: true, desc: "Which player submitted this build." },
    { key: "timesUsed", label: "Used", num: true, sortable: true, desc: "Total battles this build has fought." },
    // Won/Lost merged into one "W-L" column (sorts by wins) - two single-
    // digit columns were costing a full extra header+padding's worth of
    // width for information the Win Rate column right next to it already
    // summarizes anyway.
    { key: "timesWon", label: "W-L", num: true, sortable: true, desc: "Wins and losses for this build." },
    { key: "winRate", label: "Win Rate", num: true, sortable: true, desc: "Percentage of battles this build has won." },
    { key: "pointsScored", label: "Pts For", num: true, sortable: true, desc: "Total points this build has scored." },
    { key: "pointsAgainst", label: "Pts Against", num: true, sortable: true, desc: "Total points scored against this build." },
    { key: "netRating", label: "Net Rating", num: true, sortable: true, desc: "Points scored divided by points allowed. Above 1.00 means this build scores more than it allows." },
    { key: "pointsPerBattle", label: "Pts/Battle", num: true, sortable: true, desc: "Average points scored per battle." },
    { key: "form", label: "Trend", center: true, sortable: false, desc: "Recent win-rate trend, heatmap colored (red = cold, green/teal = hot)." },
    { key: "streak", label: "Streak", center: true, sortable: false, desc: "Current win or loss streak, as of the most recent battle." },
    { key: "clutchRate", label: "Clutch Rate", num: true, sortable: true, desc: "Win rate in battles where this build's side was tied or behind going in - performance under pressure, not just overall record." },
    { key: "oppQuality", label: "Opp. Quality", num: true, sortable: true, desc: "Win rate adjusted for the strength of opponents actually faced - the same record against tougher competition scores higher here." },
    { key: "offVolatility", label: "Off. Vol.", num: true, sortable: true, compact: true, desc: "Offensive Volatility: how much this build's scoring varies across its WINS. Low = wins the same way every time. High = wins unpredictably." },
    { key: "defVolatility", label: "Def. Vol.", num: true, sortable: true, compact: true, desc: "Defensive Volatility: how much the points scored against this build varies across its LOSSES. Low = loses the same way every time. High = loses unpredictably." },
    { key: "volatility", label: "True Vol.", num: true, sortable: true, compact: true, desc: "True Volatility: Offensive + Defensive Volatility added together - how unpredictable this build is in both winning and losing." }
  ];

  // A build needs at least this many recorded uses before any of its rate/
  // average-based stats are presented as real numbers - Win Rate, Pts For,
  // Pts Against, Net Rating, Pts/Battle, and Volatility all get noisier the
  // fewer battles they're built from, and a 2-use build going 2-0 shouldn't
  // rank above a 40-use build going 28-12 just because 100% beats 70%. Below
  // this many uses, each of those columns shows an "insufficient sample"
  // badge instead of the number and sorts to the bottom regardless of sort
  // direction (see sortRows) - the same treatment Volatility already had,
  // now applied consistently across every derived-stat column. Raw counts
  // (Used, W-L) aren't gated since they're the sample size itself, not a
  // rate computed from it - there's nothing misleading about a true "2-0."
  var BUILD_STAT_MIN_SAMPLE = 10;


  // Reads ?focus=<buildId> off the URL - how the global search widget
  // (js/search.js) deep-links into a specific build row. Plain regex
  // rather than URLSearchParams purely for the older-browser-safety
  // convention this codebase already follows elsewhere.
  function getQueryParam_(name) {
    var m = new RegExp("[?&]" + name + "=([^&]*)").exec(window.location.search);
    return m ? decodeURIComponent(m[1].replace(/\+/g, " ")) : null;
  }

  function partsLookup(parts) {
    var byId = {};
    (parts || []).forEach(function (p) { byId[p.partId] = p; });
    return byId;
  }

  function buildsLookup(builds) {
    var byId = {};
    (builds || []).forEach(function (b) { byId[b.buildId] = b; });
    return byId;
  }

  // bladeSlot/fullBuildLabel live in render.js (shared with Stats Lab and
  // Player Profile) so build-label formatting - including the ratchet
  // "1-60" display convention and never falling back to a raw build_id -
  // can't drift between pages.
  var bladeSlot = R.bladeSlotOf;

  // Small inline thumbnail of just the Blade part. A same-size placeholder
  // renders when there's no image (rather than nothing at all) so every
  // row stays the same height - a missing image on some rows but not
  // others was making rows look unevenly spaced/misaligned.
  function bladeImageHTML(build, partsById) {
    var slot = bladeSlot(build);
    var part = slot && partsById[slot.pid];
    if (part && part.imageUrl) {
      return '<img class="blade-thumb" src="' + U.esc(part.imageUrl) + '" alt="" loading="lazy" onerror="this.outerHTML=\'<span class=&quot;blade-thumb-placeholder&quot;></span>\'">';
    }
    return '<span class="blade-thumb-placeholder"></span>';
  }

  // One pass over the whole statsLabSource feed builds every build's
  // chronological battle-by-battle record at once (keyed off the Match
  // Database's date, falling back to the shared seq counter when two
  // battles land on the same date) - far cheaper than re-scanning all
  // battles once per build row, which is what buildMatchHistoryRows does
  // for the one expanded row. Feeds the Trend arrow, Streak, and
  // Volatility Rating columns.
  function buildFormMaps_(data) {
    var matchesById = {};
    (data.matches || []).forEach(function (m) { matchesById[m.matchId] = m; });
    var map = {};
    (data.statsLabSource || []).forEach(function (b) {
      var m = matchesById[b.matchId];
      var date = m ? m.date : null;
      if (b.buildIdA) {
        var wonA = b.winnerPlayerId === b.playerAId;
        (map[b.buildIdA] = map[b.buildIdA] || []).push({ date: date, seq: b.seq, won: wonA, pointsFor: wonA ? b.pointsAwarded : 0, pointsAgainst: wonA ? 0 : b.pointsAwarded });
      }
      if (b.buildIdB) {
        var wonB = b.winnerPlayerId === b.playerBId;
        (map[b.buildIdB] = map[b.buildIdB] || []).push({ date: date, seq: b.seq, won: wonB, pointsFor: wonB ? b.pointsAwarded : 0, pointsAgainst: wonB ? 0 : b.pointsAwarded });
      }
    });
    Object.keys(map).forEach(function (id) {
      map[id].sort(function (x, y) {
        var xt = x.date ? new Date(x.date).getTime() : 0, yt = y.date ? new Date(y.date).getTime() : 0;
        if (xt !== yt) return xt - yt;
        return (x.seq || 0) - (y.seq || 0);
      });
    });
    return map;
  }

  // "3W" / "2L" - the build's current run as of its most recent recorded
  // battle. Empty string (not "0") when there's no history yet.
  function streakLabel_(wlSequence) {
    if (!wlSequence.length) return "";
    var last = wlSequence[wlSequence.length - 1];
    var count = 0;
    for (var i = wlSequence.length - 1; i >= 0 && wlSequence[i] === last; i--) count++;
    return count + last;
  }

  function stdev_(nums) {
    if (nums.length < 2) return 0;
    var mean = nums.reduce(function (a, b) { return a + b; }, 0) / nums.length;
    var variance = nums.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / nums.length;
    return Math.sqrt(variance);
  }

  // Offensive Volatility = standard deviation of points SCORED across this
  // build's WINS (winning by Spin one battle and Xtreme the next is
  // volatile offensively; winning the same way every time is steady).
  // Defensive Volatility = standard deviation of points ALLOWED across
  // this build's LOSSES (losing narrowly sometimes and getting blown out
  // other times is volatile defensively; losing the same way every time
  // is steady). True Volatility = Offensive + Defensive (per Skyler, Dec
  // 2026) - captures a build that's unpredictable in BOTH directions, not
  // just one, since a build can have a steady win pattern but wildly
  // inconsistent losses (or vice versa) and the old single combined-sum
  // metric alone didn't let you see which direction the volatility was
  // coming from. All three return null (not 0) below BUILD_STAT_MIN_SAMPLE
  // total uses, same low-sample gating as every other derived column.
  function splitVolatility_(sequence) {
    if (sequence.length < BUILD_STAT_MIN_SAMPLE) return { off: null, def: null, total: null };
    var winPts = sequence.filter(function (s) { return s.won; }).map(function (s) { return s.pointsFor; });
    var lossPts = sequence.filter(function (s) { return !s.won; }).map(function (s) { return s.pointsAgainst; });
    var off = stdev_(winPts), def = stdev_(lossPts);
    return { off: off, def: def, total: off + def };
  }

  // Opponent Quality = opponent-adjusted win rate (same definition the
  // Sheet's Build Intelligence tab already uses, StatsEngine.gs's
  // computeBuildIntelligence, never previously surfaced on the website).
  // For every battle a build fought, look up the OPPONENT build's own raw
  // win rate (ungated - a build's true win rate regardless of its own
  // sample size, since this is being used as a weight, not presented on
  // its own), average those across all of this build's battles, then shift
  // this build's own win rate by how far that average opponent strength
  // sits from a neutral 50%. A build with an identical raw win rate to
  // another build can score higher here if it's been facing tougher
  // competition - answers "is this record padded by weak opponents, or
  // earned against strong ones," which raw Win Rate alone can't show.
  // Clamped to [0,1] since the shift could otherwise push outside a valid
  // rate at the extremes.
  function buildOpponentQualityMap_(data) {
    var rawWinRateById = {};
    (data.buildStats || []).forEach(function (b) { rawWinRateById[b.buildId] = b.winRate; });

    var ownWinRates = {}, opponentRates = {}; // buildId -> [] of opponent raw win rates faced
    (data.statsLabSource || []).forEach(function (ev) {
      if (ev.buildIdA) (opponentRates[ev.buildIdA] = opponentRates[ev.buildIdA] || []).push(rawWinRateById.hasOwnProperty(ev.buildIdB) ? rawWinRateById[ev.buildIdB] : 0.5);
      if (ev.buildIdB) (opponentRates[ev.buildIdB] = opponentRates[ev.buildIdB] || []).push(rawWinRateById.hasOwnProperty(ev.buildIdA) ? rawWinRateById[ev.buildIdA] : 0.5);
    });

    var out = {};
    Object.keys(opponentRates).forEach(function (buildId) {
      var ownRate = rawWinRateById.hasOwnProperty(buildId) ? rawWinRateById[buildId] : 0;
      var list = opponentRates[buildId];
      var avgOpp = list.length ? list.reduce(function (a, b) { return a + b; }, 0) / list.length : 0.5;
      out[buildId] = Math.max(0, Math.min(1, ownRate + (avgOpp - 0.5)));
    });
    return out;
  }

  // Clutch Rate = win rate specifically in battles where this build's side
  // was tied or behind in the match score going INTO that battle (derived
  // from feed_battle_log's score_a_after/score_b_after - the previous
  // battle's resulting score IS the "score before" for the next one, or
  // 0-0 for a match's first valid battle). Answers "does this build
  // perform under pressure, or only pad a lead" - a build that's 70%
  // overall but only 40% when behind is a very different build from one
  // that's 70% everywhere. Redo/voided rows are skipped entirely (they
  // don't represent real score progression), matching the same
  // countable-battle filtering used everywhere else in GBL.
  function buildClutchMap_(data) {
    var matchPlayers = {};
    (data.matches || []).forEach(function (m) { matchPlayers[m.matchId] = { a: m.playerAId, b: m.playerBId }; });

    var byMatch = {};
    (data.battleLog || []).forEach(function (ev) {
      if (ev.isRedo || ev.isVoided || !ev.buildIdA || !ev.buildIdB) return;
      (byMatch[ev.matchId] = byMatch[ev.matchId] || []).push(ev);
    });

    var stats = {}; // buildId -> { opportunities, wins }
    function ensure(buildId) { return stats[buildId] || (stats[buildId] = { opportunities: 0, wins: 0 }); }

    Object.keys(byMatch).forEach(function (matchId) {
      var mp = matchPlayers[matchId];
      if (!mp) return;
      var evs = byMatch[matchId].slice().sort(function (a, b) { return (a.seq || 0) - (b.seq || 0); });
      var beforeA = 0, beforeB = 0;
      evs.forEach(function (ev) {
        var aIsBehindOrTied = beforeA <= beforeB;
        var bIsBehindOrTied = beforeB <= beforeA;
        var winnerIsA = ev.winnerPlayerId === mp.a;
        var winnerIsB = ev.winnerPlayerId === mp.b;
        if (aIsBehindOrTied) {
          var sa = ensure(ev.buildIdA);
          sa.opportunities++;
          if (winnerIsA) sa.wins++;
        }
        if (bIsBehindOrTied) {
          var sb = ensure(ev.buildIdB);
          sb.opportunities++;
          if (winnerIsB) sb.wins++;
        }
        beforeA = U.num(ev.scoreAAfter, beforeA);
        beforeB = U.num(ev.scoreBAfter, beforeB);
      });
    });

    var out = {};
    Object.keys(stats).forEach(function (buildId) {
      var s = stats[buildId];
      out[buildId] = { rate: s.opportunities > 0 ? s.wins / s.opportunities : null, opportunities: s.opportunities };
    });
    return out;
  }

  // matchHistory is only computed for the row currently expanded (see
  // render()) - looping every build's full battle history on every
  // render/sort would be wasted work for builds the admin never opens.
  var CLUTCH_MIN_OPPORTUNITIES = 5; // fewer than this many behind-or-tied battles, Clutch Rate reads as insufficient sample even if the build's total uses clear BUILD_STAT_MIN_SAMPLE

  function enrichRow(r, partsById, buildsById, playerLookup, data, includeHistory, formMaps, oppQualityMap, clutchMap) {
    var build = buildsById[r.buildId];
    var slot = bladeSlot(build);
    var bladePart = slot && partsById[slot.pid];
    var sequence = (formMaps && formMaps[r.buildId]) || [];
    var wl = sequence.map(function (s) { return s.won ? "W" : "L"; }).join("");
    // Every rate/average column (not the raw Used/W-L counts) reads as null
    // below BUILD_STAT_MIN_SAMPLE uses - see the constant's comment. The
    // underlying numbers are still kept on the row (prefixed raw*) so the
    // build detail panel, which a user explicitly opened for this one
    // build, can still show its real small-sample numbers rather than
    // hiding data someone deliberately asked to see.
    var sufficientSample = r.timesUsed >= BUILD_STAT_MIN_SAMPLE;
    var vol = splitVolatility_(sequence);
    var clutch = (clutchMap && clutchMap[r.buildId]) || { rate: null, opportunities: 0 };
    var clutchRate = (sufficientSample && clutch.opportunities >= CLUTCH_MIN_OPPORTUNITIES) ? clutch.rate : null;
    var oppQuality = sufficientSample && oppQualityMap && oppQualityMap.hasOwnProperty(r.buildId) ? oppQualityMap[r.buildId] : null;
    return {
      raw: r,
      build: build,
      label: R.buildLabelOrFallback(build, partsById, r.buildId),
      bladePartId: slot ? slot.pid : "",
      bladeName: bladePart ? bladePart.displayName : "",
      playerName: playerLookup(r.playerId).displayName,
      timesUsed: r.timesUsed, timesWon: r.timesWon, timesLost: Math.max(0, r.timesUsed - r.timesWon),
      sufficientSample: sufficientSample,
      winRate: sufficientSample ? r.winRate : null,
      pointsScored: sufficientSample ? r.pointsScored : null,
      pointsAgainst: sufficientSample ? r.pointsAgainst : null,
      netRating: sufficientSample ? r.netRating : null,
      pointsPerBattle: sufficientSample ? r.pointsPerBattle : null,
      rawWinRate: r.winRate, rawPointsScored: r.pointsScored, rawPointsAgainst: r.pointsAgainst,
      rawNetRating: r.netRating, rawPointsPerBattle: r.pointsPerBattle,
      finishDistribution: r.finishDistribution || {},
      lossFinishDistribution: r.lossFinishDistribution || {},
      last10: wl.slice(-10),
      fullForm: wl,
      streak: streakLabel_(wl),
      offVolatility: vol.off,
      defVolatility: vol.def,
      volatility: vol.total,
      clutchRate: clutchRate,
      clutchOpportunities: clutch.opportunities,
      oppQuality: oppQuality,
      matchHistory: includeHistory ? buildMatchHistoryRows(r.buildId, data, partsById, buildsById, playerLookup) : []
    };
  }

  // Every statsLabSource row is one valid battle (one per side already
  // distinguished by build_id_a/build_id_b), so a build's match history is
  // just every row where it appears on either side, newest first. Matched
  // against the Match Database purely for the date/link - the battle row
  // itself already carries the opponent build, opponent player, finish,
  // and points, so no extra lookups are needed for the core result.
  // Raised from 12 to 40 for a fuller picture of a build's season - the
  // list below is wrapped in a scrollable container (see matchHistoryHTML)
  // so the detail panel doesn't balloon to 40 rows tall on every expand.
  var MATCH_HISTORY_SHOWN = 40;

  function buildMatchHistoryRows(buildId, data, partsById, buildsById, playerLookup) {
    var matchesById = {};
    (data.matches || []).forEach(function (m) { matchesById[m.matchId] = m; });
    var rows = [];
    (data.statsLabSource || []).forEach(function (b) {
      var isA = b.buildIdA === buildId, isB = !isA && b.buildIdB === buildId;
      if (!isA && !isB) return;
      var won = isA ? b.winnerPlayerId === b.playerAId : b.winnerPlayerId === b.playerBId;
      var opponentBuildId = isA ? b.buildIdB : b.buildIdA;
      var opponentPlayerId = isA ? b.playerBId : b.playerAId;
      var m = matchesById[b.matchId];
      rows.push({
        matchId: b.matchId,
        seq: b.seq,
        won: won,
        finishType: b.finishType,
        pointsFor: won ? b.pointsAwarded : 0,
        opponentBuildLabel: R.buildLabelOrFallback(buildsById[opponentBuildId], partsById, opponentBuildId),
        opponentPlayerName: playerLookup(opponentPlayerId).displayName,
        date: m ? m.date : null
      });
    });
    rows.sort(function (a, b) {
      var at = a.date ? new Date(a.date).getTime() : 0, bt = b.date ? new Date(b.date).getTime() : 0;
      if (bt !== at) return bt - at;
      return (b.seq || 0) - (a.seq || 0);
    });
    return rows;
  }

  function matchHistoryHTML(history) {
    if (!history.length) {
      return '<div class="eyebrow" style="margin:16px 0 8px;">Match History</div>' +
        '<div style="color:var(--text-faint);font-size:0.85rem;">No logged battles for this build yet.</div>';
    }
    var shown = history.slice(0, MATCH_HISTORY_SHOWN);
    var rows = shown.map(function (h) {
      return '<a href="match.html?id=' + encodeURIComponent(h.matchId) + '" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 0;border-bottom:1px solid var(--line);font-size:0.85rem;color:inherit;text-decoration:none;">' +
        '<span style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">' +
        '<span style="font-weight:800;min-width:16px;color:' + (h.won ? "var(--xtreme)" : "var(--spin)") + ';">' + (h.won ? "W" : "L") + '</span>' +
        '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;">vs <strong style="font-family:var(--data);">' + U.esc(h.opponentBuildLabel) + '</strong> <span style="color:var(--text-faint);">— ' + U.esc(h.opponentPlayerName) + '</span></span>' +
        '</span>' +
        '<span style="color:var(--text-faint);flex-shrink:0;white-space:nowrap;font-size:0.8rem;">' +
        (R.FINISH_LABELS[h.finishType] || h.finishType || "—") + (h.pointsFor ? " +" + h.pointsFor : "") +
        (h.date ? " · " + U.fmtDateShort(h.date) : "") + '</span></a>';
    }).join("");
    var caption = history.length > MATCH_HISTORY_SHOWN
      ? '<div style="color:var(--text-faint);font-size:0.78rem;margin-top:8px;">Showing ' + MATCH_HISTORY_SHOWN + ' most recent of ' + history.length + ' battles.</div>'
      : "";
    // Scrollable at 40 rows deep so the detail panel doesn't balloon in
    // height every time a well-used build is expanded - the row count
    // itself (and the caption above) still tells the full story.
    return '<div class="eyebrow" style="margin:16px 0 8px;">Match History</div>' +
      '<div style="max-height:420px;overflow-y:auto;">' + rows + '</div>' + caption;
  }

  function buildDetailHTML(e) {
    var topWin = R.topFinish(e.finishDistribution);
    var topLoss = R.topFinish(e.lossFinishDistribution);
    // Title/eyebrow stays the site's default blue (.eyebrow's own color) -
    // only the VALUE text is win/loss-coded, green for a win and red for a
    // loss (same neon green as Xtreme Finish elsewhere), so the two
    // callouts are tellable apart at a glance instead of both reading in
    // the same blue.
    var callouts = '<div style="display:flex;gap:22px;flex-wrap:wrap;margin-bottom:14px;">' +
      (topWin ? '<div><div class="eyebrow" style="margin-bottom:4px;">Most Common Win</div><div style="font-family:var(--data);font-weight:700;color:var(--xtreme);">' + U.esc(topWin.label) + ' Finish <span style="color:var(--text-faint);font-weight:400;">(' + topWin.count + ')</span></div></div>' : "") +
      (topLoss ? '<div><div class="eyebrow" style="margin-bottom:4px;">Most Common Loss</div><div style="font-family:var(--data);font-weight:700;color:var(--spin);">' + U.esc(topLoss.label) + ' Finish <span style="color:var(--text-faint);font-weight:400;">(' + topLoss.count + ')</span></div></div>' : "") +
      '</div>';
    return '<div style="padding:14px 16px;">' +
      callouts +
      '<div class="eyebrow" style="margin-bottom:10px;">When ' + U.esc(e.label) + ' Wins</div>' +
      R.finishBarHTML(e.finishDistribution) +
      '<div class="eyebrow" style="margin:16px 0 10px;">When ' + U.esc(e.label) + ' Loses</div>' +
      R.finishBarHTML(e.lossFinishDistribution) +
      '<div style="display:flex;gap:22px;flex-wrap:wrap;margin-top:14px;font-size:0.85rem;color:var(--text-dim);">' +
      '<span><strong style="color:var(--text);">' + U.pct(e.rawWinRate) + '</strong> win rate</span>' +
      '<span><strong style="color:var(--text);">' + e.rawPointsScored + '</strong> pts for</span>' +
      '<span><strong style="color:var(--text);">' + e.rawPointsAgainst + '</strong> pts against</span>' +
      '<span><strong style="color:' + R.netRatingColor(e.rawNetRating) + ';">' + e.rawNetRating.toFixed(2) + '</strong> net rating</span>' +
      '<span><strong style="color:var(--text);">' + e.rawPointsPerBattle.toFixed(2) + '</strong> pts/battle</span>' +
      '<span><strong style="color:var(--text);">' + e.timesWon + '-' + e.timesLost + '</strong> battle record</span>' +
      (e.offVolatility !== null ? '<span><strong style="color:var(--text);">' + e.offVolatility.toFixed(2) + '</strong> off. volatility</span>' : "") +
      (e.defVolatility !== null ? '<span><strong style="color:var(--text);">' + e.defVolatility.toFixed(2) + '</strong> def. volatility</span>' : "") +
      (e.volatility !== null ? '<span><strong style="color:var(--text);">' + e.volatility.toFixed(2) + '</strong> true volatility</span>' : "") +
      (e.clutchRate !== null ? '<span><strong style="color:var(--text);">' + U.pct(e.clutchRate) + '</strong> clutch rate (' + e.clutchOpportunities + ' tied/behind battles)</span>' : "") +
      (e.oppQuality !== null ? '<span><strong style="color:var(--text);">' + U.pct(e.oppQuality) + '</strong> opponent quality</span>' : "") +
      (e.sufficientSample ? "" : '<span style="color:var(--text-faint);">Table stats above show as n&lt;' + BUILD_STAT_MIN_SAMPLE + ' with only ' + e.timesUsed + ' use' + (e.timesUsed === 1 ? "" : "s") + ' so far - numbers here are this build\'s real record, just not enough yet to rank fairly against heavily-used builds.</span>') +
      '</div>' +
      matchHistoryHTML(e.matchHistory || []) +
      '</div>';
  }

  function sortRows(rows) {
    var dir = sortDir === "asc" ? 1 : -1;
    return rows.slice().sort(function (a, b) {
      var av, bv;
      if (sortKey === "build") { av = a.label.toLowerCase(); bv = b.label.toLowerCase(); }
      else if (sortKey === "player") { av = a.playerName.toLowerCase(); bv = b.playerName.toLowerCase(); }
      else { av = a[sortKey]; bv = b[sortKey]; }
      // Insufficient-sample values (null, e.g. Volatility below
      // VOLATILITY_MIN_SAMPLE uses) always sort to the bottom no matter
      // which direction is active - a small-sample "n/a" should never
      // outrank a real number just because the sort flipped to ascending.
      var aNull = av === null || av === undefined;
      var bNull = bv === null || bv === undefined;
      if (aNull && bNull) return 0;
      if (aNull) return 1;
      if (bNull) return -1;
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return 0;
    });
  }

  function renderHeaderRow() {
    return "<tr>" + COLUMNS.map(function (c) {
      var cls = (c.num ? "num " : "") + (c.center ? "center " : "") + (c.compact ? "col-compact " : "") + (c.sortable ? "sortable" : "");
      var arrow = sortKey === c.key ? '<span class="sort-arrow">' + (sortDir === "asc" ? "▲" : "▼") + "</span>" : "";
      // Native title tooltip - shows on hover after the browser's own
      // delay (no extra JS/CSS needed), explains what the metric means
      // without cluttering the header itself. Doesn't interfere with the
      // click-to-sort handler below.
      var titleAttr = c.desc ? ' title="' + U.esc(c.desc) + '"' : "";
      return '<th class="' + cls.trim() + '" data-sort-key="' + c.key + '"' + titleAttr + '>' + c.label + arrow + "</th>";
    }).join("") + "</tr>";
  }

  // These three are full-dataset scans (every battle, every build) - they
  // only need to run ONCE when the feed data first loads, not on every
  // render() call. render() used to recompute them on every keystroke in
  // the search box, every sort click, and every row expand/collapse,
  // which is what was making the page feel laggy as battle history grew.
  // Cached here and only rebuilt if loadBuildAnalytics_ is called again
  // with fresh data (see the load handler below).
  var FORM_MAPS = null, OPP_QUALITY_MAP = null, CLUTCH_MAP = null;

  function render(data) {
    var el = document.getElementById("builds-table");
    var playerLookup = R.playerLookup(data.players);
    var partsById = partsLookup(data.parts);
    var buildsById = buildsLookup(data.builds);

    var enriched = ALL_ROWS.map(function (r) {
      return enrichRow(r, partsById, buildsById, playerLookup, data, r.buildId === expandedBuildId, FORM_MAPS, OPP_QUALITY_MAP, CLUTCH_MAP);
    });

    var filtered = enriched.filter(function (e) {
      if (filterPlayerId && e.raw.playerId !== filterPlayerId) return false;
      if (filterBladePartId && e.bladePartId !== filterBladePartId) return false;
      if (filterText) {
        var hit = e.label.toLowerCase().indexOf(filterText) !== -1 || e.playerName.toLowerCase().indexOf(filterText) !== -1;
        if (!hit) return false;
      }
      return true;
    });

    if (!filtered.length) {
      el.innerHTML = enriched.length
        ? R.emptyBlock("No builds match your filters", "Try clearing the search, player, or blade filter.")
        : R.emptyBlock("No build data yet", "Build stats appear once battles have been logged.");
      return;
    }

    var rows = sortRows(filtered);
    var colCount = COLUMNS.length;

    el.innerHTML = '<div class="table-wrap"><table class="data-table builds-table"><thead>' + renderHeaderRow() + '</thead><tbody>' +
      rows.map(function (e) {
        var img = bladeImageHTML(e.build, partsById);
        var lowSample = e.timesUsed < LOW_SAMPLE_THRESHOLD;
        var sampleBadge = lowSample ? '<span class="badge" title="Small sample size">n&lt;' + LOW_SAMPLE_THRESHOLD + '</span>' : '';
        var isOpen = expandedBuildId === e.raw.buildId;
        // Shared "not enough uses yet" badge for every gated rate/average
        // column - same look as Volatility's existing one, now reused
        // everywhere that column is null for the same reason.
        var insufficientBadge = '<span class="badge" title="Needs at least ' + BUILD_STAT_MIN_SAMPLE + ' uses">n&lt;' + BUILD_STAT_MIN_SAMPLE + '</span>';
        var rowHTML = '<tr class="build-row" data-build-id="' + U.esc(e.raw.buildId) + '" style="cursor:pointer;">' +
          '<td><span class="build-cell"><span class="sort-arrow" style="opacity:0.5;">' + (isOpen ? "▾" : "▸") + '</span>' + img + '<span style="font-family:var(--data)">' + U.esc(e.label) + '</span></span></td>' +
          '<td>' + U.esc(e.playerName) + '</td>' +
          '<td class="num"><span class="num-cell">' + sampleBadge + e.timesUsed + '</span></td>' +
          '<td class="num"><span class="num-cell">' + e.timesWon + '-' + e.timesLost + '</span></td>' +
          '<td class="num"><span class="num-cell">' + (e.winRate === null ? insufficientBadge : U.pct(e.winRate)) + '</span></td>' +
          '<td class="num"><span class="num-cell">' + (e.pointsScored === null ? insufficientBadge : e.pointsScored) + '</span></td>' +
          '<td class="num"><span class="num-cell">' + (e.pointsAgainst === null ? insufficientBadge : e.pointsAgainst) + '</span></td>' +
          '<td class="num"><span class="num-cell"' + (e.netRating === null ? "" : ' style="color:' + R.netRatingColor(e.netRating) + ';font-weight:700;"') + '>' + (e.netRating === null ? insufficientBadge : e.netRating.toFixed(2)) + '</span></td>' +
          '<td class="num"><span class="num-cell">' + (e.pointsPerBattle === null ? insufficientBadge : e.pointsPerBattle.toFixed(2)) + '</span></td>' +
          '<td class="center">' + R.trendBadgeHTML(e.fullForm, BUILD_STAT_MIN_SAMPLE) + '</td>' +
          '<td class="center" style="font-family:var(--data);color:' + (e.streak.indexOf("W") !== -1 ? "var(--xtreme)" : e.streak.indexOf("L") !== -1 ? "var(--spin)" : "var(--text-faint)") + ';">' + U.esc(e.streak || "—") + '</td>' +
          '<td class="num"><span class="num-cell">' + (e.clutchRate === null ? insufficientBadge : U.pct(e.clutchRate)) + '</span></td>' +
          '<td class="num"><span class="num-cell">' + (e.oppQuality === null ? insufficientBadge : U.pct(e.oppQuality)) + '</span></td>' +
          '<td class="num col-compact"><span class="num-cell">' + (e.offVolatility === null ? insufficientBadge : e.offVolatility.toFixed(2)) + '</span></td>' +
          '<td class="num col-compact"><span class="num-cell">' + (e.defVolatility === null ? insufficientBadge : e.defVolatility.toFixed(2)) + '</span></td>' +
          '<td class="num col-compact"><span class="num-cell">' + (e.volatility === null ? insufficientBadge : e.volatility.toFixed(2)) + '</span></td></tr>';
        if (isOpen) {
          rowHTML += '<tr class="build-detail-row"><td colspan="' + colCount + '" style="padding:0;background:var(--bg-elevated);">' + buildDetailHTML(e) + '</td></tr>';
        }
        return rowHTML;
      }).join("") + "</tbody></table></div>";

    el.querySelectorAll("th.sortable").forEach(function (th) {
      th.addEventListener("click", function () {
        var key = th.getAttribute("data-sort-key");
        if (sortKey === key) {
          sortDir = sortDir === "asc" ? "desc" : "asc";
        } else {
          sortKey = key;
          sortDir = "desc";
        }
        render(data);
      });
    });

    el.querySelectorAll("tr.build-row").forEach(function (tr) {
      tr.addEventListener("click", function () {
        var id = tr.getAttribute("data-build-id");
        expandedBuildId = expandedBuildId === id ? null : id;
        render(data);
      });
    });
  }

  window.APP_DATA.loadAppData().then(function (data) {
    if (!data.meta.buildStats.ok) { document.getElementById("builds-table").innerHTML = R.errorBlock(data.meta.buildStats.error, "feed_build_stats"); return; }

    ALL_ROWS = data.buildStats.slice();
    FORM_MAPS = buildFormMaps_(data);
    OPP_QUALITY_MAP = buildOpponentQualityMap_(data);
    CLUTCH_MAP = buildClutchMap_(data);

    var playerLookup = R.playerLookup(data.players);
    var partsById = partsLookup(data.parts);
    var buildsById = buildsLookup(data.builds);

    var playerSelect = document.getElementById("build-player-filter");
    var bladeSelect = document.getElementById("build-blade-filter");
    var seenPlayers = {}, seenBlades = {};

    ALL_ROWS.forEach(function (r) {
      if (!seenPlayers[r.playerId]) {
        seenPlayers[r.playerId] = true;
        var pOpt = document.createElement("option");
        pOpt.value = r.playerId;
        pOpt.textContent = playerLookup(r.playerId).displayName;
        playerSelect.appendChild(pOpt);
      }
      var slot = bladeSlot(buildsById[r.buildId]);
      if (slot && !seenBlades[slot.pid]) {
        seenBlades[slot.pid] = true;
        var part = partsById[slot.pid];
        var bOpt = document.createElement("option");
        bOpt.value = slot.pid;
        bOpt.textContent = (part && part.displayName) || slot.pid;
        bladeSelect.appendChild(bOpt);
      }
    });

    // Sort each dropdown's options alphabetically (first/placeholder option stays put).
    [playerSelect, bladeSelect].forEach(function (sel) {
      var opts = Array.prototype.slice.call(sel.options, 1);
      opts.sort(function (a, b) { return a.textContent.localeCompare(b.textContent); });
      opts.forEach(function (o) { sel.appendChild(o); });
    });

    // Deep-link support for the global search widget: ?focus=<buildId>
    // auto-expands that build's row (same detail panel a manual click
    // would open) and scrolls/highlights it, without touching any of the
    // page's own filters - the build shows wherever the default view
    // already places it.
    var focusBuildId = getQueryParam_("focus");
    if (focusBuildId && ALL_ROWS.some(function (r) { return r.buildId === focusBuildId; })) {
      expandedBuildId = focusBuildId;
    }

    render(data);

    if (focusBuildId) {
      // Find by attribute value directly rather than interpolating the ID
      // into a CSS selector string - avoids any need to escape quotes/
      // special characters that might appear in a build_id.
      var focusRow = null;
      document.querySelectorAll("tr.build-row").forEach(function (tr) {
        if (!focusRow && tr.getAttribute("data-build-id") === focusBuildId) focusRow = tr;
      });
      if (focusRow) {
        focusRow.scrollIntoView({ behavior: "smooth", block: "center" });
        focusRow.classList.add("search-highlight");
      }
    }

    document.getElementById("build-search").addEventListener("input", function (e) {
      filterText = e.target.value.trim().toLowerCase();
      render(data);
    });
    playerSelect.addEventListener("change", function (e) {
      filterPlayerId = e.target.value;
      render(data);
    });
    bladeSelect.addEventListener("change", function (e) {
      filterBladePartId = e.target.value;
      render(data);
    });
  }).catch(function (err) {
    document.getElementById("builds-table").innerHTML = R.errorBlock(err && err.code, "a data feed");
  });
})();
