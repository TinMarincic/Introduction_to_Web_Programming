/* Shared helpers: escaping, dates, formatting, small UI primitives. */
(function () {
  "use strict";

  var HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" };

  function esc(value) {
    if (value === null || value === undefined) return "";
    return String(value).replace(/[&<>"'`]/g, function (ch) { return HTML_ESCAPES[ch]; });
  }

  /* Only http(s) URLs or plain relative paths are allowed into src/href attributes. */
  function safeUrl(value, fallback) {
    fallback = fallback || "";
    if (typeof value !== "string") return fallback;
    var url = value.trim();
    if (!url) return fallback;
    if (/^https?:\/\//i.test(url)) {
      return /^https?:\/\/[^\s"'<>\\]+$/i.test(url) ? url : fallback;
    }
    // Relative paths only: no scheme (javascript:, data:, ...), no protocol-relative //host.
    if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.indexOf("//") === 0 || /["'<>\\]/.test(url)) {
      return fallback;
    }
    // Team photos have spaces and non-ASCII letters in their file names.
    return url.indexOf("%") === -1 ? encodeURI(url) : url;
  }

  function pad(n) { return n < 10 ? "0" + n : String(n); }

  /* yyyy-mm-dd in the visitor's local time (never toISOString, which is UTC). */
  function isoDate(date) {
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
  }

  function parseIsoDate(value) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || "");
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function addDays(date, days) {
    var d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    d.setDate(d.getDate() + days);
    return d;
  }

  function today() {
    var now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }

  /* "2027-01-04" -> "04.01.2027." */
  function formatDate(value) {
    var d = parseIsoDate(value);
    if (!d) return value ? String(value) : "";
    return pad(d.getDate()) + "." + pad(d.getMonth() + 1) + "." + d.getFullYear() + ".";
  }

  var WEEKDAYS_SHORT = ["Ned", "Pon", "Uto", "Sri", "Čet", "Pet", "Sub"];
  var WEEKDAYS = ["Nedjelja", "Ponedjeljak", "Utorak", "Srijeda", "Četvrtak", "Petak", "Subota"];

  function weekdayName(date, short) {
    return (short ? WEEKDAYS_SHORT : WEEKDAYS)[date.getDay()];
  }

  /* "09:00:00" -> "09:00" */
  function formatTime(value) {
    var m = /^(\d{1,2}):(\d{2})/.exec(value || "");
    return m ? pad(Number(m[1])) + ":" + m[2] : (value || "");
  }

  function hourOf(value) {
    var m = /^(\d{1,2}):/.exec(value || "");
    return m ? Number(m[1]) : NaN;
  }

  /* Bosnian plural: 1 sat, 2 sata, 5 sati */
  function plural(n, one, few, many) {
    var mod10 = n % 10, mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function hoursLabel(n) {
    return n + " " + plural(n, "sat", "sata", "sati");
  }

  function spotsLabel(n) {
    if (n <= 0) return "popunjeno";
    return n + " " + plural(n, "slobodno mjesto", "slobodna mjesta", "slobodnih mjesta");
  }

  function byteLength(str) {
    return new TextEncoder().encode(str || "").length;
  }

  var SESSION_TYPES = { Private_instruction: "Privatna instrukcija", Ski_school: "Škola skijanja" };
  var STATUSES = { confirmed: "Potvrđeno", pending: "Na čekanju", cancelled: "Otkazano" };

  function sessionTypeLabel(v) { return SESSION_TYPES[v] || v || ""; }
  function statusLabel(v) { return STATUSES[v] || v || ""; }

  /* ---------- UI primitives ---------- */

  var UI = {};

  UI.toast = {
    success: function (msg) { window.toastr.success(msg); },
    error: function (msg) { window.toastr.error(msg); },
    info: function (msg) { window.toastr.info(msg); },
    warning: function (msg) { window.toastr.warning(msg); }
  };

  /*
   * Promise-based confirmation using the shared Bootstrap modal in index.html.
   * Resolves true as soon as "Potvrdi" is clicked, false when dismissed. Dialogs are queued:
   * a new one opens only after the previous one has finished hiding (Bootstrap ignores
   * show()/hide() calls made during a transition).
   */
  var confirmQueue = Promise.resolve();

  function openConfirm(message, options) {
    return new Promise(function (resolveOpen) {
      var modalEl = document.getElementById("confirm-modal");
      var okBtn = document.getElementById("confirm-modal-ok");
      document.getElementById("confirm-modal-title").textContent = options.title || "Potvrda";
      document.getElementById("confirm-modal-message").textContent = message;
      okBtn.textContent = options.confirmText || "Potvrdi";
      okBtn.className = "btn " + (options.danger === false ? "btn-primary" : "btn-danger");

      var modal = window.bootstrap.Modal.getOrCreateInstance(modalEl);
      var shown = false;
      var answered = false;
      var resolveAnswer, resolveHidden;
      var answer = new Promise(function (r) { resolveAnswer = r; });
      var hidden = new Promise(function (r) { resolveHidden = r; });

      function settle(value) {
        if (answered) return;
        answered = true;
        resolveAnswer(value);
      }
      function onShown() {
        shown = true;
        if (answered) modal.hide();
      }
      function onOk() {
        settle(true);
        if (shown) modal.hide();
      }
      function onHidden() {
        okBtn.removeEventListener("click", onOk);
        modalEl.removeEventListener("shown.bs.modal", onShown);
        modalEl.removeEventListener("hidden.bs.modal", onHidden);
        settle(false);
        resolveHidden();
      }
      okBtn.addEventListener("click", onOk);
      modalEl.addEventListener("shown.bs.modal", onShown);
      modalEl.addEventListener("hidden.bs.modal", onHidden);
      modal.show();
      resolveOpen({ answer: answer, hidden: hidden });
    });
  }

  UI.confirm = function (message, options) {
    var opened = confirmQueue.then(function () { return openConfirm(message, options || {}); });
    confirmQueue = opened.then(function (d) { return d.hidden; }, function () { return null; });
    return opened.then(function (d) { return d.answer; });
  };

  /* Disables a button and shows a spinner while a promise runs. */
  UI.busy = function (button, promise, busyText) {
    var $btn = $(button);
    if (!$btn.length) return promise;
    var original = $btn.data("label") || $btn.html();
    $btn.data("label", original);
    $btn.prop("disabled", true).attr("aria-busy", "true")
      .html('<span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>' + esc(busyText || "Molimo sačekajte…"));
    function restore() {
      $btn.prop("disabled", false).removeAttr("aria-busy").html(original);
    }
    return promise.then(function (v) { restore(); return v; }, function (e) { restore(); throw e; });
  };

  UI.loading = function (text) {
    return '<div class="state state-loading" role="status"><span class="spinner-border spinner-border-sm" aria-hidden="true"></span><span>' +
      esc(text || "Učitavanje…") + "</span></div>";
  };

  UI.empty = function (text) {
    return '<div class="state state-empty">' + esc(text) + "</div>";
  };

  UI.errorState = function (text) {
    return '<div class="state state-error" role="alert"><i class="bi bi-exclamation-circle" aria-hidden="true"></i><span>' +
      esc(text) + '</span> <button type="button" class="btn btn-link p-0 align-baseline" data-action="retry">Pokušaj ponovo</button></div>';
  };

  UI.showAlert = function (el, type, message) {
    var $el = $(el);
    $el.removeClass("alert-success alert-danger alert-info alert-warning d-none")
      .addClass("alert alert-" + type).attr("role", type === "danger" ? "alert" : "status").text(message).prop("hidden", false);
  };

  UI.hideAlert = function (el) {
    $(el).prop("hidden", true).text("");
  };

  /* Password show/hide buttons: <button class="password-toggle" data-target="#id"> */
  UI.initPasswordToggles = function (root) {
    $(root).on("click", ".password-toggle", function () {
      var input = document.querySelector(this.getAttribute("data-target"));
      if (!input) return;
      var show = input.type === "password";
      input.type = show ? "text" : "password";
      this.setAttribute("aria-pressed", show ? "true" : "false");
      this.setAttribute("aria-label", show ? "Sakrij lozinku" : "Prikaži lozinku");
      $(this).find("i").toggleClass("bi-eye", !show).toggleClass("bi-eye-slash", show);
    });
  };

  UI.modal = function (id) {
    return window.bootstrap.Modal.getOrCreateInstance(document.getElementById(id));
  };

  window.Utils = {
    esc: esc,
    safeUrl: safeUrl,
    isoDate: isoDate,
    parseIsoDate: parseIsoDate,
    addDays: addDays,
    today: today,
    formatDate: formatDate,
    formatTime: formatTime,
    hourOf: hourOf,
    weekdayName: weekdayName,
    plural: plural,
    hoursLabel: hoursLabel,
    spotsLabel: spotsLabel,
    byteLength: byteLength,
    sessionTypeLabel: sessionTypeLabel,
    statusLabel: statusLabel,
    pad: pad
  };
  window.UI = UI;
})();
