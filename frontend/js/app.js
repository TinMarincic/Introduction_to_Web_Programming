/* Wires the views to the router and keeps the navigation in sync with the session. */
(function () {
  "use strict";

  var P = window.Pages;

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
      auth.textContent = "Odjava";
      auth.setAttribute("href", "#home");
      auth.setAttribute("data-action", "logout");
    } else {
      auth.textContent = "Prijava";
      auth.setAttribute("href", "#sign_in");
      auth.removeAttribute("data-action");
    }
  }

  document.getElementById("auth-button").addEventListener("click", function (e) {
    if (this.getAttribute("data-action") !== "logout") return;
    e.preventDefault();
    Session.clear();
    UI.toast.info("Odjavljeni ste.");
    Router.go("home");
  });

  Session.onChange(function () {
    updateNav();
    var view = Router.current();
    // Leave pages that need a role the visitor no longer has.
    if ((view === "admin_panel" && !Session.hasRole("admin")) ||
        (view === "instructor_panel" && !Session.hasRole("instructor"))) {
      Router.go("home");
    }
  });

  Router.define("home", { onCreate: P.home.onCreate, onReady: P.home.onReady });
  Router.define("about", { title: "O nama" });
  Router.define("team", { title: "Tim", onCreate: P.team.onCreate, onReady: P.team.onReady });
  Router.define("reviews", { title: "Recenzije", onCreate: P.reviews.onCreate, onReady: P.reviews.onReady });
  Router.define("services", { title: "Usluge i cijene", onCreate: P.services.onCreate, onReady: P.services.onReady });
  Router.define("booking", { title: "Rezervacija", onCreate: P.booking.onCreate, onReady: P.booking.onReady });
  Router.define("contact", { title: "Kontakt", onCreate: P.contact.onCreate, onReady: P.contact.onReady });
  Router.define("sign_in", { title: "Prijava", onCreate: P.auth.signIn.onCreate, onReady: P.auth.signIn.onReady });
  Router.define("register", { title: "Registracija", onCreate: P.auth.register.onCreate, onReady: P.auth.register.onReady });
  Router.define("forgot_password", { title: "Zaboravljena lozinka", onCreate: P.auth.forgot.onCreate, onReady: P.auth.forgot.onReady });
  Router.define("reset_password", { title: "Nova lozinka", onCreate: P.auth.reset.onCreate, onReady: P.auth.reset.onReady });
  Router.define("verify_email", { action: P.auth.verifyEmail });
  Router.define("admin_panel", { title: "Admin panel", roles: ["admin"], onCreate: P.admin.onCreate, onReady: P.admin.onReady });
  Router.define("instructor_panel", { title: "Moj panel", roles: ["instructor"], onCreate: P.instructor.onCreate, onReady: P.instructor.onReady });

  updateNav();
  Router.start("home");
})();
