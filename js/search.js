/* =========================================================
   GLOBAL BLADE LEAGUE — global search
   A small header widget, present on every page, that jumps straight
   to a matching player (player.html?id=) or build (builds.html?
   focus=, which builds.js reads to auto-expand that row - see the
   focus-param handling added there). Indexes data.players and
   data.buildStats, both already loaded by window.APP_DATA on every
   page via the shared/memoized loadAppData() promise, so this adds
   no extra network calls beyond what the page was already making.
   ========================================================= */
(function () {
  "use strict";
  var U = window.APP_UTILS, R = window.APP_RENDER;
  var toggle, panel, input, resultsEl;
  var PLAYERS = [], BUILDS = [];
  var activeIndex = -1;

  function buildIndex_(data) {
    var partsById = {}; (data.parts || []).forEach(function (p) { partsById[p.partId] = p; });
    var buildsById = {}; (data.builds || []).forEach(function (b) { buildsById[b.buildId] = b; });
    var playerLookup = R.playerLookup(data.players || []);

    PLAYERS = (data.players || []).map(function (p) {
      return { type: "Player", label: p.displayName, sub: p.country || "", href: "player.html?id=" + encodeURIComponent(p.playerId) };
    });

    var seen = {};
    BUILDS = (data.buildStats || []).filter(function (b) {
      if (seen[b.buildId]) return false;
      seen[b.buildId] = true;
      return true;
    }).map(function (b) {
      var pilot = playerLookup(b.playerId);
      return { type: "Build", label: R.buildLabelOrFallback(buildsById[b.buildId], partsById, b.buildId), sub: pilot.displayName, href: "builds.html?focus=" + encodeURIComponent(b.buildId) };
    });
  }

  function search_(q) {
    q = q.trim().toLowerCase();
    if (!q) return [];
    var hitP = PLAYERS.filter(function (r) { return r.label.toLowerCase().indexOf(q) !== -1; }).slice(0, 5);
    var hitB = BUILDS.filter(function (r) { return r.label.toLowerCase().indexOf(q) !== -1 || r.sub.toLowerCase().indexOf(q) !== -1; }).slice(0, 5);
    return hitP.concat(hitB);
  }

  function renderResults_(list) {
    activeIndex = -1;
    if (!list.length) {
      resultsEl.innerHTML = input.value.trim() ? '<div class="search-empty">No matches.</div>' : '<div class="search-empty">Search players or builds…</div>';
      return;
    }
    resultsEl.innerHTML = list.map(function (r, i) {
      return '<a class="search-result-row" href="' + U.esc(r.href) + '" data-idx="' + i + '">' +
        '<span class="search-result-type">' + U.esc(r.type) + '</span>' +
        '<span class="search-result-label">' + U.esc(r.label) + (r.sub ? ' <span class="search-result-sub">— ' + U.esc(r.sub) + '</span>' : '') + '</span>' +
        '</a>';
    }).join("");
  }

  function updateActive_(rows) {
    rows.forEach(function (r, i) { r.classList.toggle("active", i === activeIndex); });
    if (activeIndex >= 0) rows[activeIndex].scrollIntoView({ block: "nearest" });
  }

  function openPanel_() { panel.hidden = false; renderResults_(search_(input.value)); }
  function closePanel_() { panel.hidden = true; input.value = ""; resultsEl.innerHTML = ""; activeIndex = -1; }

  document.addEventListener("DOMContentLoaded", function () {
    toggle = document.querySelector(".search-toggle");
    panel = document.querySelector(".search-panel");
    if (!toggle || !panel) return;
    input = panel.querySelector(".search-input");
    resultsEl = panel.querySelector(".search-results");

    toggle.addEventListener("click", function (e) {
      e.stopPropagation();
      if (panel.hidden) { openPanel_(); input.focus(); } else { closePanel_(); }
    });
    document.addEventListener("click", function (e) {
      if (!panel.hidden && !panel.contains(e.target) && e.target !== toggle) closePanel_();
    });
    // "/" jumps to search from anywhere on the page (the standard site-
    // search shortcut convention), except while the visitor is already
    // typing into some other field.
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !panel.hidden) { closePanel_(); return; }
      if (e.key === "/" && panel.hidden) {
        var tag = document.activeElement && document.activeElement.tagName;
        if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
          e.preventDefault(); openPanel_(); input.focus();
        }
      }
    });
    input.addEventListener("input", function () { renderResults_(search_(input.value)); });
    input.addEventListener("keydown", function (e) {
      var rows = resultsEl.querySelectorAll(".search-result-row");
      if (!rows.length) return;
      if (e.key === "ArrowDown") { e.preventDefault(); activeIndex = Math.min(activeIndex + 1, rows.length - 1); updateActive_(rows); }
      else if (e.key === "ArrowUp") { e.preventDefault(); activeIndex = Math.max(activeIndex - 1, 0); updateActive_(rows); }
      else if (e.key === "Enter") {
        e.preventDefault();
        var target = activeIndex >= 0 ? rows[activeIndex] : rows[0];
        if (target) window.location.href = target.getAttribute("href");
      }
    });

    if (window.APP_DATA && typeof window.APP_DATA.loadAppData === "function") {
      window.APP_DATA.loadAppData().then(function (data) { buildIndex_(data); }).catch(function () { /* search just stays empty if feeds fail - every other page already shows its own error state */ });
    }
  });
})();
