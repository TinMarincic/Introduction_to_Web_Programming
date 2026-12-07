/* Shared helpers: escaping, dates, formatting, small UI primitives. */
(function () {
  "use strict";

  var HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" };

  function esc(value) {
    if (value === null || value === undefined) return "";
    return String(value).replace(/[&<>"'`]/g, function (ch) { return HTML_ESCAPES[ch]; });
  }

  /*
   * URLs from the API that go into src/href attributes. Allowed: absolute http(s) URLs and
   * relative paths on this site (instructor photos such as "assets/img/team/Goran Crnoja U1.jpg").
   * Anything with control characters, surrounding whitespace or another scheme (javascript:, data:,
   * //other-host) gets the fallback. The result is the browser-resolved, percent-encoded URL.
   * Relative paths are resolved from the site root, not from the current page (/tim/, /usluge/, …).
   */
  var UNSAFE_URL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029"'<>\\`]/;

  function safeUrl(value, fallback) {
    fallback = fallback || "";
    if (typeof value !== "string" || !value) return fallback;
    if (UNSAFE_URL_CHARS.test(value) || /^\s|\s$/.test(value)) return fallback;
    var absolute = /^https?:\/\//i.test(value);
    // Spaces are only expected in relative file names; absolute URLs must already be encoded.
    if (absolute && /\s/.test(value)) return fallback;
    if (!absolute && (/^[a-z][a-z0-9+.-]*:/i.test(value) || /^[\\/]{2}/.test(value))) return fallback;
    var url;
    try {
      url = new URL(value, window.location.origin + "/");
    } catch (e) {
      return fallback;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return fallback;
    if (!absolute && url.origin !== window.location.origin) return fallback;
    return url.href;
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

  /*
   * The school works in Europe/Sarajevo time and the API decides what is "past" in that zone,
   * so "today" and "now" must not depend on the visitor's own time zone.
   */
  var ZONE = "Europe/Sarajevo";
  var zoneFormat;

  function zoneParts(at) {
    var d = at || new Date();
    if (zoneFormat === undefined) {
      try {
        zoneFormat = new Intl.DateTimeFormat("en-CA", {
          timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
        });
      } catch (e) {
        zoneFormat = null;
      }
    }
    if (!zoneFormat) {
      return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: d.getMinutes() };
    }
    var p = {};
    zoneFormat.formatToParts(d).forEach(function (part) { p[part.type] = part.value; });
    return { year: Number(p.year), month: Number(p.month), day: Number(p.day), hour: Number(p.hour) % 24, minute: Number(p.minute) };
  }

  /* Current date and hour in Sarajevo: { date: "yyyy-mm-dd", hour: 0-23, minute } */
  function zoneNow() {
    var p = zoneParts();
    return { date: p.year + "-" + pad(p.month) + "-" + pad(p.day), hour: p.hour, minute: p.minute };
  }

  /* Today's date in Sarajevo as a local Date at midnight (for calendar arithmetic and pickers). */
  function today() {
    var p = zoneParts();
    return new Date(p.year, p.month - 1, p.day);
  }

  /* "2027-01-04" -> "04.01.2027." */
  function formatDate(value) {
    var d = parseIsoDate(value);
    if (!d) return value ? String(value) : "";
    return pad(d.getDate()) + "." + pad(d.getMonth() + 1) + "." + d.getFullYear() + ".";
  }

  /* "2027-01-04", "2027-01-08" -> "04.01. – 08.01.2027." */
  function formatRange(start, end) {
    var a = parseIsoDate(start), b = parseIsoDate(end);
    if (!a || !b) return formatDate(start) + (end ? " – " + formatDate(end) : "");
    var left = pad(a.getDate()) + "." + pad(a.getMonth() + 1) + "." + (a.getFullYear() !== b.getFullYear() ? a.getFullYear() + "." : "");
    return left + " – " + formatDate(end);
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

  /* Phone numbers for display: "+38761222333" -> "+387 61 222 333". Other formats are shown as stored. */
  function formatPhone(value) {
    var raw = value === null || value === undefined ? "" : String(value).trim();
    var compact = raw.replace(/[\s/-]/g, "");
    var m = /^(?:\+|00)387(\d{2})(\d{3})(\d{3,4})$/.exec(compact);
    if (m) return "+387 " + m[1] + " " + m[2] + " " + m[3];
    if (/^\+\d{8,15}$/.test(compact) && window.intlTelInputUtils) {
      var formatted = window.intlTelInputUtils.formatNumber(compact, null, window.intlTelInputUtils.numberFormat.INTERNATIONAL);
      if (formatted && formatted.replace(/\D/g, "") === compact.replace(/\D/g, "")) return formatted;
    }
    return raw;
  }

  /* tel: link for a stored number (digits and a leading + only). */
  function telHref(value) {
    return "tel:" + String(value || "").replace(/[^+\d]/g, "");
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

  // Errors and warnings stay longer than confirmations: they usually ask the visitor to do something.
  UI.toast = {
    success: function (msg) { window.toastr.success(msg); },
    error: function (msg) { window.toastr.error(msg, "", { timeOut: 12000, extendedTimeOut: 4000 }); },
    info: function (msg) { window.toastr.info(msg); },
    warning: function (msg) { window.toastr.warning(msg, "", { timeOut: 9000, extendedTimeOut: 3000 }); }
  };

  /*
   * The free backend sleeps when idle and the first request can take up to a minute.
   * After SLOW_AFTER_MS of waiting, every loading state and busy button explains that in place.
   */
  var SLOW_AFTER_MS = 5000;
  var SLOW_TEXT = "Server se pokreće, ovo može potrajati do minute…";

  function slowNote() {
    var note = document.createElement("div");
    note.className = "slow-note";
    note.setAttribute("role", "status");
    note.innerHTML = '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span><span>' + esc(SLOW_TEXT) + "</span>";
    return note;
  }

  /* Calls place(noteElement) if the promise is still pending after SLOW_AFTER_MS; removes the note when it settles. */
  UI.whenSlow = function (promise, place) {
    var note = null;
    var timer = setTimeout(function () {
      note = slowNote();
      place(note);
    }, SLOW_AFTER_MS);
    function done() {
      clearTimeout(timer);
      if (note && note.parentNode) note.parentNode.removeChild(note);
    }
    Promise.resolve(promise).then(done, done);
    return promise;
  };

  /* Loading placeholders from UI.loading() get the same note; one timer checks them while any are on the page. */
  var slowTimer = null;
  function checkSlowStates() {
    var pending = document.querySelectorAll(".state-loading[data-since]:not(.is-slow)");
    var now = Date.now();
    pending.forEach(function (el) {
      if (now - Number(el.getAttribute("data-since")) < SLOW_AFTER_MS) return;
      el.classList.add("is-slow");
      var text = document.createElement("span");
      text.className = "slow-text";
      text.textContent = SLOW_TEXT;
      el.appendChild(text);
    });
    if (!pending.length) {
      clearInterval(slowTimer);
      slowTimer = null;
    }
  }
  function watchSlowStates() {
    if (!slowTimer) slowTimer = setInterval(checkSlowStates, 1000);
  }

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
      var messageEl = document.getElementById("confirm-modal-message");
      messageEl.textContent = message;
      // options.image: a picture of what the question is about (e.g. the gallery photo to delete).
      var imageSrc = options.image ? safeUrl(options.image) : "";
      if (imageSrc) {
        var img = document.createElement("img");
        img.className = "confirm-image";
        img.alt = "";
        img.src = imageSrc;
        messageEl.insertBefore(img, messageEl.firstChild);
      }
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
      // Bootstrap ignores hide() while the dialog is still fading in, so a quick "Odustani"
      // is remembered here and applied once the dialog is shown.
      function onDismiss(e) {
        if (!e.target.closest("[data-bs-dismiss=modal]")) return;
        settle(false);
        if (shown) modal.hide();
      }
      function onHidden() {
        okBtn.removeEventListener("click", onOk);
        modalEl.removeEventListener("click", onDismiss);
        modalEl.removeEventListener("shown.bs.modal", onShown);
        modalEl.removeEventListener("hidden.bs.modal", onHidden);
        settle(false);
        resolveHidden();
      }
      okBtn.addEventListener("click", onOk);
      modalEl.addEventListener("click", onDismiss);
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

  /*
   * Disables a button and shows a spinner while a promise runs, then restores the label it had
   * when this call started (never a label remembered from an earlier call).
   */
  UI.busy = function (button, promise, busyText) {
    var $btn = $(button);
    if (!$btn.length) return promise;
    var btn = $btn[0];
    if (btn.getAttribute("aria-busy") === "true") return promise;
    var original = btn.innerHTML;
    $btn.prop("disabled", true).attr("aria-busy", "true")
      .html('<span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>' + esc(busyText || "Molimo sačekajte…"));
    UI.whenSlow(promise, function (note) {
      // The button already shows a spinner: the note under it is text only.
      var spinner = note.querySelector(".spinner-border");
      if (spinner) spinner.parentNode.removeChild(spinner);
      var group = btn.closest(".input-group, .panel-section-head");
      var footer = btn.closest(".modal-footer");
      if (footer) footer.insertBefore(note, footer.firstChild);
      else if (group) group.parentNode.insertBefore(note, group.nextSibling);
      else btn.parentNode.insertBefore(note, btn.nextSibling);
    });
    function restore() {
      $btn.prop("disabled", false).removeAttr("aria-busy").html(original);
    }
    return promise.then(function (v) { restore(); return v; }, function (e) { restore(); throw e; });
  };

  UI.loading = function (text, inline) {
    watchSlowStates();
    return '<div class="state state-loading' + (inline ? " state-inline" : "") + '" role="status" data-since="' + Date.now() + '">' +
      '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span><span>' + esc(text || "Učitavanje…") + "</span></div>";
  };

  UI.empty = function (text) {
    return '<div class="state state-empty">' + esc(text) + "</div>";
  };

  UI.errorState = function (text) {
    return '<div class="state state-error" role="alert"><i class="bi bi-exclamation-circle" aria-hidden="true"></i><span>' +
      esc(text) + '</span><button type="button" class="btn btn-outline-primary" data-action="retry">Učitaj ponovo</button></div>';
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
    zoneNow: zoneNow,
    formatDate: formatDate,
    formatRange: formatRange,
    formatTime: formatTime,
    hourOf: hourOf,
    weekdayName: weekdayName,
    plural: plural,
    hoursLabel: hoursLabel,
    spotsLabel: spotsLabel,
    byteLength: byteLength,
    formatPhone: formatPhone,
    telHref: telHref,
    sessionTypeLabel: sessionTypeLabel,
    statusLabel: statusLabel,
    pad: pad
  };
  window.UI = UI;
})();
