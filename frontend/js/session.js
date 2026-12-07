/*
 * Login session: { token, user: { id, name, surname, username, role } } as returned by POST /auth/login.
 * The role is only used to decide what the UI shows; the API checks every permission itself.
 */
(function () {
  "use strict";

  var KEY = "unisport.session";
  var LEGACY_KEYS = ["user_token", "userRole", "user_id"];
  var listeners = [];

  function read() {
    try {
      var raw = window.localStorage.getItem(KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || typeof data.token !== "string" || !data.user || typeof data.user !== "object") return null;
      return data;
    } catch (e) {
      return null;
    }
  }

  function notify(reason) {
    var current = read();
    listeners.forEach(function (fn) {
      try { fn(current, reason || null); } catch (e) { /* ignore listener errors */ }
    });
  }

  var Session = {
    get: read,

    set: function (token, user) {
      try {
        window.localStorage.setItem(KEY, JSON.stringify({ token: token, user: user }));
      } catch (e) {
        UI.toast.error(I18n.t("Prijava nije moguća jer preglednik blokira lokalnu pohranu."));
      }
      notify();
    },

    updateUser: function (user) {
      var s = read();
      if (!s) return;
      Session.set(s.token, user);
    },

    /*
     * Ends the session. `reason` ({ view, message, level, returnTo }) is passed to the listeners;
     * app.js then reloads the page so no data of the ended session stays in the DOM.
     */
    clear: function (reason) {
      try {
        window.localStorage.removeItem(KEY);
      } catch (e) { /* ignore */ }
      notify(reason);
    },

    token: function () {
      var s = read();
      return s ? s.token : null;
    },

    user: function () {
      var s = read();
      return s ? s.user : null;
    },

    role: function () {
      var u = Session.user();
      return u ? u.role : null;
    },

    isLoggedIn: function () {
      return !!Session.token();
    },

    hasRole: function () {
      var role = Session.role();
      for (var i = 0; i < arguments.length; i++) {
        if (arguments[i] === role) return true;
      }
      return false;
    },

    onChange: function (fn) {
      listeners.push(fn);
    }
  };

  // Remove values stored by the old version of the site (token + role in separate keys).
  try {
    LEGACY_KEYS.forEach(function (k) { window.localStorage.removeItem(k); });
  } catch (e) { /* ignore */ }

  // Keep tabs in sync: logging out in one tab logs out the others.
  window.addEventListener("storage", function (e) {
    if (e.key === KEY) notify();
  });

  window.Session = Session;
})();
