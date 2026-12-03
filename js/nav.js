/* Shared nav wiring: mobile menu toggle + active-link highlighting.
   Runs on every page. No dependency on data.js/config.js. */
(function () {
  "use strict";
  var OPEN_ICON = "☰", CLOSE_ICON = "✕";

  document.addEventListener("DOMContentLoaded", function () {
    var page = document.body.getAttribute("data-page");
    if (page) {
      document.querySelectorAll("nav.main-nav a[data-page]").forEach(function (a) {
        if (a.getAttribute("data-page") === page) a.classList.add("active");
      });
    }
    var toggle = document.querySelector(".nav-toggle");
    var nav = document.querySelector("nav.main-nav");
    var header = document.querySelector("header.site-header");
    if (!toggle || !nav) return;

    // Header height sync (Dec 2026 fix): the mobile nav panel and its
    // backdrop used to assume the header was always exactly 64px tall
    // (matching .bar's fixed height) and anchored themselves with a
    // hardcoded "top: 64px". But header-meta.js injects an extra
    // season/date strip INSIDE the same sticky header on every page,
    // arriving asynchronously after its own feed fetch - which makes the
    // real header taller than 64px. The sticky header then visually sat
    // on top of (and ate taps meant for) the first link or two of the
    // open nav panel, which is exactly the "menu opens but tapping a
    // link does nothing" bug reported on iOS. Measuring the header's
    // real height and publishing it as a CSS variable - re-measured
    // whenever the header's own size changes, not just once on load -
    // keeps the panel/backdrop correctly positioned no matter what the
    // header currently contains.
    function syncHeaderHeight_() {
      if (!header) return;
      var h = Math.round(header.getBoundingClientRect().height);
      if (h > 0) document.documentElement.style.setProperty("--header-h", h + "px");
    }
    syncHeaderHeight_();
    window.addEventListener("resize", syncHeaderHeight_);
    window.addEventListener("orientationchange", syncHeaderHeight_);
    if (header && "ResizeObserver" in window) {
      new ResizeObserver(syncHeaderHeight_).observe(header);
    } else {
      // Fallback for browsers without ResizeObserver: the meta strip
      // normally lands within a second of page load (one small feed
      // fetch), so a couple of delayed re-measures after load covers it
      // without needing to poll forever.
      setTimeout(syncHeaderHeight_, 400);
      setTimeout(syncHeaderHeight_, 1200);
    }

    // Backdrop (Dec 2026): a dimmed scrim behind the slide-in mobile panel,
    // created here rather than hand-added to every page's HTML. Clicking
    // it closes the menu, same as tapping outside any other overlay on
    // the site. Hidden on desktop widths entirely via CSS.
    var backdrop = document.createElement("div");
    backdrop.className = "nav-backdrop";
    document.body.appendChild(backdrop);

    // iOS-safe scroll lock. A plain "overflow:hidden" on <body> does NOT
    // reliably stop background scrolling in iOS Safari - the page can
    // still rubber-band/scroll behind the fixed nav panel via touch, which
    // reads as "the menu is broken" even when the links themselves are
    // fine. The reliable cross-browser fix is to pin the body in place
    // with position:fixed at its current scroll offset while the panel is
    // open, then restore the exact scroll position on close.
    var lockedScrollY = 0;
    function lockScroll_() {
      lockedScrollY = window.scrollY || window.pageYOffset || 0;
      document.body.style.top = -lockedScrollY + "px";
      document.body.classList.add("nav-open-lock");
    }
    function unlockScroll_() {
      document.body.classList.remove("nav-open-lock");
      document.body.style.top = "";
      window.scrollTo(0, lockedScrollY);
    }

    function setOpen(open) {
      nav.classList.toggle("open", open);
      backdrop.classList.toggle("open", open);
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.textContent = open ? CLOSE_ICON : OPEN_ICON;
      if (open) { syncHeaderHeight_(); lockScroll_(); } else { unlockScroll_(); }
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
