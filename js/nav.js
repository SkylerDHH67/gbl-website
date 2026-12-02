/* Shared nav wiring: mobile menu toggle + active-link highlighting.
   Runs on every page. No dependency on data.js/config.js. */
(function () {
  "use strict";
  var OPEN_ICON = "☰", CLOSE_ICON = "✕"; // ☰ / ✕

  document.addEventListener("DOMContentLoaded", function () {
    var page = document.body.getAttribute("data-page");
    if (page) {
      document.querySelectorAll("nav.main-nav a[data-page]").forEach(function (a) {
        if (a.getAttribute("data-page") === page) a.classList.add("active");
      });
    }
    var toggle = document.querySelector(".nav-toggle");
    var nav = document.querySelector("nav.main-nav");
    if (!toggle || !nav) return;

    // Backdrop (Dec 2026): a dimmed scrim behind the slide-in mobile panel,
    // created here rather than hand-added to every page's HTML. Clicking
    // it closes the menu, same as tapping outside any other overlay on
    // the site. Hidden on desktop widths entirely via CSS.
    var backdrop = document.createElement("div");
    backdrop.className = "nav-backdrop";
    document.body.appendChild(backdrop);

    function setOpen(open) {
      nav.classList.toggle("open", open);
      backdrop.classList.toggle("open", open);
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.textContent = open ? CLOSE_ICON : OPEN_ICON;
      // Scroll-lock the page behind the panel while it's open - otherwise
      // the home page (long, scrollable) could still be dragged/scrolled
      // underneath the fixed overlay, which felt broken on a touch device.
      document.body.classList.toggle("nav-open-lock", open);
    }

    toggle.addEventListener("click", function () { setOpen(!nav.classList.contains("open")); });
    backdrop.addEventListener("click", function () { setOpen(false); });
    nav.querySelectorAll("a").forEach(function (a) {
      a.addEventListener("click", function () { setOpen(false); });
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav.classList.contains("open")) setOpen(false);
    });
  });
})();
