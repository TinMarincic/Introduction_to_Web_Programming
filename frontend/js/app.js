/* Wires the views to the router and keeps the navigation in sync with the session. */
(function () {
  "use strict";

  var P = window.Pages;
  var t = I18n.t;

  function updateNav() {
    var role = Session.role();
    var loggedIn = Session.isLoggedIn();

    document.querySelectorAll("[data-only-for]").forEach(function (el) {
      el.hidden = el.getAttribute("data-only-for") !== role;
    });
    document.querySelectorAll("[data-hide-for]").forEach(function (el) {
      el.hidden = el.getAttribute("data-hide-for") === role;
    });

    var auth = document.getElementById("auth-button");
    if (loggedIn) {
      auth.textContent = t("Odjava");
      auth.setAttribute("href", I18n.root);
      auth.setAttribute("data-action", "logout");
    } else {
      auth.textContent = t("Prijava");
      auth.setAttribute("href", I18n.root + "#sign_in");
      auth.removeAttribute("data-action");
    }
  }

  document.getElementById("auth-button").addEventListener("click", function (e) {
    if (this.getAttribute("data-action") !== "logout") return;
    e.preventDefault();
    // A page with unsaved changes asks first (instructor availability).
    Router.confirmLeave("home").then(function (ok) {
      if (ok) Session.clear({ view: "home", message: t("Odjavljeni ste."), level: "info" });
    });
  });

  /*
   * When a session ends (logout here or in another tab, expired token, another account signed in
   * elsewhere) the page is reloaded, so tables and bookings rendered for that session do not stay
   * in the hidden views of this tab. The message is shown again after the reload.
   */
  var FLASH_KEY = "unisport.flash";
  var PRIVATE_VIEWS = { admin_panel: true, instructor_panel: true };
  var activeToken = Session.token();
  // Pages render with whatever session is stored when they open, so keep track of it there too.
  document.addEventListener("route:change", function () { activeToken = Session.token(); });

  function reloadClean(reason) {
    reason = reason || {};
    var current = Router.current();
    var view = reason.view || (current && !PRIVATE_VIEWS[current] ? current : "home");
    try {
      window.sessionStorage.setItem(FLASH_KEY, JSON.stringify({
        message: reason.message || t("Odjavljeni ste."),
        level: reason.level || "info",
        returnTo: reason.returnTo || null
      }));
    } catch (e) { /* storage blocked: the page still reloads, only the message is lost */ }
    history.replaceState(null, "", Router.urlFor(view));
    window.location.reload();
  }

  function showFlash() {
    var flash = null;
    try {
      flash = JSON.parse(window.sessionStorage.getItem(FLASH_KEY) || "null");
      window.sessionStorage.removeItem(FLASH_KEY);
    } catch (e) { flash = null; }
    if (!flash || typeof flash.message !== "string") return;
    var level = { info: 1, warning: 1, success: 1, error: 1 }[flash.level] ? flash.level : "info";
    UI.toast[level](flash.message);
    if (flash.returnTo) Router.setReturnTarget(flash.returnTo);
  }

  Session.onChange(function (session, reason) {
    var token = session ? session.token : null;
    var ended = !!activeToken && token !== activeToken;
    activeToken = token;
    updateNav();
    if (ended) {
      reloadClean(reason);
      return;
    }
    var view = Router.current();
    // Leave pages that need a role the visitor no longer has.
    if ((view === "admin_panel" && !Session.hasRole("admin")) ||
        (view === "instructor_panel" && !Session.hasRole("instructor"))) {
      Router.go("home");
    }
  });

  Router.define("home", { onCreate: P.home.onCreate, onReady: P.home.onReady });
  var aboutVideo = null;
  Router.define("about", {
    title: t("O nama"),
    onReady: function (el) {
      if (aboutVideo) aboutVideo.disconnect();
      aboutVideo = window.loopVideos(el.querySelectorAll(".about-video video"));
    }
  });
  Router.define("team", { title: t("Tim"), onCreate: P.team.onCreate, onReady: P.team.onReady });
  Router.define("reviews", { title: t("Recenzije"), onCreate: P.reviews.onCreate, onReady: P.reviews.onReady });
  Router.define("services", { title: t("Usluge i cijene"), onCreate: P.services.onCreate, onReady: P.services.onReady });
  Router.define("booking", { title: t("Rezervacija"), onCreate: P.booking.onCreate, onReady: P.booking.onReady });
  Router.define("contact", { title: t("Kontakt"), onCreate: P.contact.onCreate, onReady: P.contact.onReady });
  Router.define("sign_in", { title: t("Prijava"), onCreate: P.auth.signIn.onCreate, onReady: P.auth.signIn.onReady });
  Router.define("register", { title: t("Registracija"), onCreate: P.auth.register.onCreate, onReady: P.auth.register.onReady });
  Router.define("forgot_password", { title: t("Zaboravljena lozinka"), onCreate: P.auth.forgot.onCreate, onReady: P.auth.forgot.onReady });
  Router.define("reset_password", { title: t("Nova lozinka"), onCreate: P.auth.reset.onCreate, onReady: P.auth.reset.onReady });
  Router.define("verify_email", { action: P.auth.verifyEmail });
  if (I18n.lang === "en") {
    // The staff panels are Bosnian only: on an English page their users are sent to the Bosnian panel (a page load).
    ["admin_panel", "instructor_panel"].forEach(function (view) {
      Router.define(view, { action: function () { window.location.assign("/#" + view); } });
    });
  } else {
    Router.define("admin_panel", { title: "Admin panel", roles: ["admin"], onCreate: P.admin.onCreate, onReady: P.admin.onReady });
    Router.define("instructor_panel", { title: "Moj panel", roles: ["instructor"], onCreate: P.instructor.onCreate, onReady: P.instructor.onReady, canLeave: P.instructor.canLeave });
  }

  updateNav();
  showFlash();
  Router.start("home");
})();
