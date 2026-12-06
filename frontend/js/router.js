/*
 * Minimal hash router for the single-page site.
 * Each <section id="view-NAME" data-template="/tpl/NAME"> in main#spapp is the view NAME
 * (templates are requested without ".html": Cloudflare Pages serves tpl/NAME.html at that URL
 * and would redirect the .html form).
 * Hash forms: #view, #view/key=value&k2=v2 and #view?key=value.
 * Router.define(view, { title, roles, onCreate(el), onReady(el, params), action(params) })
 *   onCreate runs once after the template is inserted (bind event handlers here),
 *   onReady runs on every visit (load data here),
 *   action makes a view that has no section (e.g. the e-mail verification link).
 */
(function () {
  "use strict";

  var routes = {};
  var defaultView = "home";
  var currentView = null;
  var created = {};
  var loading = {};
  var started = false;
  var lastHandled = null;
  var currentParams = {};
  // Where to go after signing in: the last page visited before the sign-in pages,
  // or the page that required a sign-in.
  var AUTH_VIEWS = { sign_in: true, register: true, forgot_password: true, reset_password: true };
  var returnTarget = null;

  function has(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }

  function parseHash(hash) {
    var raw = (hash || "").replace(/^#/, "");
    var view = raw, query = "";
    var cut = raw.search(/[/?]/);
    if (cut !== -1) {
      view = raw.slice(0, cut);
      query = raw.slice(cut + 1);
    }
    var params = {};
    query.split("&").forEach(function (pair) {
      if (!pair) return;
      var i = pair.indexOf("=");
      var key = i === -1 ? pair : pair.slice(0, i);
      var val = i === -1 ? "" : pair.slice(i + 1);
      try {
        params[decodeURIComponent(key)] = decodeURIComponent(val.replace(/\+/g, " "));
      } catch (e) {
        params[key] = val;
      }
    });
    return { view: view, params: params, hasParams: query.length > 0 };
  }

  // Sections are id="view-<name>" so the URL hash (#name) never matches an element id;
  // otherwise the browser would scroll to the section on load and hide its top under the header.
  function sectionFor(view) {
    if (!/^[a-z_]+$/.test(view)) return null;
    var el = document.getElementById("view-" + view);
    return el && el.parentElement && el.parentElement.id === "spapp" ? el : null;
  }

  function setHash(view, replace) {
    var target = "#" + view;
    if (replace) {
      history.replaceState(null, "", target);
    } else if (location.hash !== target) {
      history.pushState(null, "", target);
    }
    lastHandled = location.hash;
  }

  function loadTemplate(section) {
    var url = section.getAttribute("data-template");
    if (!url) return Promise.resolve();
    if (loading[section.id]) return loading[section.id];
    loading[section.id] = fetch(url, { cache: "no-cache" }).then(function (res) {
      if (!res.ok) throw new Error("template " + res.status);
      return res.text();
    }).then(function (html) {
      section.innerHTML = html;
    }).catch(function (err) {
      delete loading[section.id];
      throw err;
    });
    return loading[section.id];
  }

  function updateActiveLinks(view) {
    document.querySelectorAll("#nav-links a[data-view]").forEach(function (a) {
      var active = a.getAttribute("data-view") === view;
      a.classList.toggle("active", active);
      if (active) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
  }

  function show(view, params, isInitial) {
    var def = routes[view] || {};
    var section = sectionFor(view);
    if (!section) {
      setHash(defaultView, true);
      return show(defaultView, {}, isInitial);
    }

    if (def.roles && def.roles.length) {
      var role = window.Session ? Session.role() : null;
      if (def.roles.indexOf(role) === -1) {
        if (!role) {
          UI.toast.info("Prijavite se da biste nastavili.");
          returnTarget = { view: view, params: params || {} };
        }
        var fallback = role ? defaultView : "sign_in";
        setHash(fallback, true);
        return show(fallback, {}, isInitial);
      }
    }

    currentView = view;
    currentParams = params || {};
    if (!has(AUTH_VIEWS, view)) returnTarget = { view: view, params: currentParams };
    document.querySelectorAll("main#spapp > section").forEach(function (s) {
      var active = s === section;
      s.classList.toggle("is-active", active);
      s.hidden = !active;
    });
    updateActiveLinks(view);
    document.title = def.title ? def.title + " – Unisport" : "Unisport – škola skijanja na Bjelašnici";
    document.dispatchEvent(new CustomEvent("route:change", { detail: { view: view } }));

    if (!isInitial) {
      window.scrollTo(0, 0);
      var main = document.getElementById("spapp");
      if (main) main.focus({ preventScroll: true });
    }

    return loadTemplate(section).then(function () {
      if (currentView !== view) return;
      if (!created[view]) {
        created[view] = true;
        if (def.onCreate) def.onCreate(section);
      }
      if (def.onReady) def.onReady(section, params || {});
      if (window.AOS) window.AOS.refreshHard();
    }).catch(function (err) {
      if (window.console) console.error(err);
      // Start from scratch on retry: insert the template again and run onCreate again.
      delete loading[section.id];
      delete created[view];
      $(section).off();
      section.innerHTML = '<div class="container py-5">' + UI.errorState("Stranicu nije moguće učitati.") + "</div>";
      $(section).one("click", "[data-action=retry]", function () { show(view, params); });
    });
  }

  /*
   * A view can hold the visitor back (e.g. unsaved changes): def.canLeave(targetView) returns true,
   * or a promise of true/false (a confirmation dialog).
   */
  function askLeave(target) {
    var def = currentView && routes[currentView];
    if (!def || !def.canLeave || target === currentView) return true;
    return def.canLeave(target);
  }

  function onLocationChange(isInitial) {
    // Link clicks fire both popstate and hashchange in most browsers: handle each URL once.
    if (!isInitial && location.hash === lastHandled) return;
    lastHandled = location.hash;
    var parsed = parseHash(location.hash);
    var view = parsed.view || defaultView;

    var allowed = isInitial ? true : askLeave(view);
    if (allowed !== true) {
      // Put the current page back in the address bar while the visitor decides.
      var target = location.hash;
      history.replaceState(null, "", "#" + currentView);
      lastHandled = location.hash;
      Promise.resolve(allowed).then(function (ok) {
        if (!ok) return;
        history.pushState(null, "", target);
        lastHandled = null;
        onLocationChange(false);
      });
      return;
    }

    if (has(routes, view) && routes[view].action) {
      setHash(defaultView, true);
      routes[view].action(parsed.params);
      return;
    }
    // Keep tokens (password reset links) out of the address bar and history.
    if (parsed.hasParams) setHash(view, true);
    show(view, parsed.params, isInitial);
  }

  window.Router = {
    define: function (view, def) { routes[view] = def; },

    start: function (fallbackView) {
      if (started) return;
      started = true;
      defaultView = fallbackView || defaultView;
      window.addEventListener("hashchange", function () { onLocationChange(false); });
      window.addEventListener("popstate", function () { onLocationChange(false); });
      onLocationChange(true);
    },

    /* Navigate in-app. Params are passed to onReady without being put in the URL. */
    go: function (view, params) {
      function go() {
        setHash(view, false);
        show(view, params || {}, false);
      }
      var allowed = askLeave(view);
      if (allowed === true) go();
      else Promise.resolve(allowed).then(function (ok) { if (ok) go(); });
    },

    /* Promise of true when the current view may be left (asks the view, see def.canLeave). */
    confirmLeave: function (view) {
      return Promise.resolve(askLeave(view));
    },

    reload: function () {
      if (currentView) show(currentView, {}, false);
    },

    current: function () { return currentView; },

    /* { view, params } of the page being shown (used to come back after signing in). */
    currentTarget: function () {
      return currentView && !has(AUTH_VIEWS, currentView) ? { view: currentView, params: currentParams } : returnTarget;
    },

    /* True if a visitor with this role may open the view. */
    allows: function (view, role) {
      var def = routes[view];
      if (!def || !sectionFor(view)) return false;
      return !(def.roles && def.roles.length && def.roles.indexOf(role) === -1);
    },

    setReturnTarget: function (target) {
      if (target && typeof target.view === "string") returnTarget = { view: target.view, params: target.params || {} };
    },

    /* The page to return to after signing in, once. */
    takeReturnTarget: function () {
      var t = returnTarget;
      returnTarget = null;
      return t;
    },

    parseHash: parseHash
  };
})();
