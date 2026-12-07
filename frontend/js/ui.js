/* Page chrome: header, mobile menu, scroll-to-top, animations and library defaults. */
(function () {
  "use strict";

  var t = I18n.t;
  var body = document.body;
  var header = document.getElementById("header");
  var toggle = document.querySelector(".mobile-nav-toggle");
  var scrollTopBtn = document.getElementById("scroll-top");

  function onScroll() {
    var scrolled = window.scrollY > 100;
    body.classList.toggle("scrolled", scrolled && !!header);
    if (scrollTopBtn) scrollTopBtn.classList.toggle("active", scrolled);
  }
  document.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("load", onScroll);

  function setMobileNav(open) {
    body.classList.toggle("mobile-nav-active", open);
    if (!toggle) return;
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    toggle.setAttribute("aria-label", open ? t("Zatvori meni") : t("Otvori meni"));
    var icon = toggle.querySelector("i");
    icon.classList.toggle("bi-list", !open);
    icon.classList.toggle("bi-x", open);
  }

  if (toggle) {
    toggle.addEventListener("click", function () {
      setMobileNav(!body.classList.contains("mobile-nav-active"));
    });
  }
  // Any link inside the open menu (including role links added later) closes it.
  document.getElementById("navmenu").addEventListener("click", function (e) {
    if (e.target.closest("a") && body.classList.contains("mobile-nav-active")) setMobileNav(false);
  });
  // Clicking the dimmed backdrop closes it too.
  document.getElementById("navmenu").addEventListener("click", function (e) {
    if (e.target.id === "navmenu" && body.classList.contains("mobile-nav-active")) setMobileNav(false);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && body.classList.contains("mobile-nav-active")) {
      setMobileNav(false);
      if (toggle) toggle.focus();
    }
  });
  document.addEventListener("route:change", function () { setMobileNav(false); });

  if (scrollTopBtn) {
    scrollTopBtn.addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  var skip = document.querySelector(".skip-link");
  if (skip) {
    skip.addEventListener("click", function (e) {
      e.preventDefault();
      document.getElementById("spapp").focus();
    });
  }

  var year = document.getElementById("copyright-year");
  if (year) year.textContent = String(new Date().getFullYear());

  window.addEventListener("load", function () {
    var preloader = document.getElementById("preloader");
    if (preloader) preloader.remove();
  });

  /*
   * toastr: escape HTML in every message (names and API messages are user-controlled).
   * Toasts sit at the bottom so they never cover the page heading and its main action button.
   */
  window.toastr.options = {
    escapeHtml: true,
    closeButton: true,
    newestOnTop: true,
    positionClass: "toast-bottom-right",
    timeOut: 6000,
    extendedTimeOut: 3000,
    preventDuplicates: true
  };

  /* jQuery Validation: Bootstrap 5 styling and Bosnian messages. */
  $.validator.setDefaults({
    // Messages are text: API errors shown under a field (showErrors) must not be parsed as HTML.
    escapeHtml: true,
    errorElement: "div",
    errorClass: "invalid-feedback",
    ignore: ":hidden, :disabled",
    // Leaving a field only re-checks it once the form was submitted or the field already shows an error.
    // (The plugin's default also checks a new value on blur: the message that appears moves the submit
    // button away during the click, so the click was lost and the other empty fields showed nothing.)
    onfocusout: function (el) {
      if (!this.checkable(el) && (el.name in this.submitted || el.name in this.invalid)) this.element(el);
    },
    highlight: function (el) { $(el).addClass("is-invalid").attr("aria-invalid", "true"); },
    unhighlight: function (el) { $(el).removeClass("is-invalid").removeAttr("aria-invalid"); },
    errorPlacement: function (error, el) {
      var group = el.closest(".field, .form-group, .mb-3");
      if (group.length) group.append(error); else error.insertAfter(el);
    }
  });
  // Re-check a field as soon as its value changes (typing, paste, autofill), not only on keyup/blur,
  // so a fixed field's message disappears before the user reaches the submit button.
  $(document).on("input change", "form input, form textarea, form select", function () {
    var v = this.form && $(this.form).data("validator");
    if (v && this.name && (this.name in v.submitted || this.name in v.invalid)) v.element(this);
  });
  $.extend($.validator.messages, {
    required: t("Ovo polje je obavezno."),
    email: t("Unesite ispravnu email adresu."),
    number: t("Unesite broj."),
    digits: t("Unesite cijeli broj."),
    min: $.validator.format(t("Vrijednost mora biti najmanje {0}.")),
    max: $.validator.format(t("Vrijednost može biti najviše {0}.")),
    range: $.validator.format(t("Unesite vrijednost od {0} do {1}.")),
    step: $.validator.format(t("Unesite višekratnik broja {0}.")),
    minlength: $.validator.format(t("Unesite najmanje {0} znakova.")),
    maxlength: $.validator.format(t("Unesite najviše {0} znakova.")),
    rangelength: $.validator.format(t("Unesite od {0} do {1} znakova.")),
    equalTo: t("Unesite istu vrijednost ponovo."),
    url: t("Unesite ispravnu web adresu."),
    date: t("Unesite ispravan datum."),
    dateISO: t("Unesite ispravan datum.")
  });
  $.validator.addMethod("maxBytes", function (value, el, max) {
    return this.optional(el) || Utils.byteLength(value) <= max;
  }, $.validator.format(t("Lozinka je preduga (najviše {0} bajtova).")));
  $.validator.addMethod("phoneValid", function (value, el) {
    var iti = window.intlTelInputGlobals && window.intlTelInputGlobals.getInstance(el);
    if (!value) return this.optional(el);
    return !!iti && iti.isValidNumber();
  }, t("Unesite ispravan broj telefona."));
  $.validator.addMethod("strictEmail", function (value, el) {
    return this.optional(el) || /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/.test(value);
  }, t("Unesite ispravnu email adresu."));

  /*
   * File pickers styled as a button: <div class="file-pick"><input type="file" class="file-input" id="x">
   * <label for="x" class="btn …">…</label><span class="file-name" data-empty="…"></span></div>.
   * The span shows the chosen file name (or how many files) instead of the browser's own English text.
   */
  window.updateFilePick = function (input) {
    var box = input && input.closest(".file-pick");
    var out = box && box.querySelector(".file-name");
    if (!out) return;
    var files = input.files || [];
    out.textContent = !files.length ? (out.getAttribute("data-empty") || "")
      : files.length === 1 ? files[0].name
      : files.length + " " + Utils.plural(files.length, "datoteka", "datoteke", "datoteka");
  };
  $(document).on("change", ".file-pick input[type=file]", function () { window.updateFilePick(this); });

  /* intl-tel-input defaults shared by all phone fields, with Bosnian country names. */
  var PREFERRED_COUNTRIES = ["ba", "hr", "rs", "me", "si", "de", "at", "ch"];
  var COUNTRY_NAMES_BS = {
    ba: "Bosna i Hercegovina", hr: "Hrvatska", rs: "Srbija", me: "Crna Gora", si: "Slovenija",
    de: "Njemačka", at: "Austrija", ch: "Švicarska"
  };
  var localizedCountries = null;

  function countryNames() {
    if (localizedCountries) return localizedCountries;
    localizedCountries = {};
    try {
      // The browser's own Bosnian names for every country, where it has Bosnian locale data.
      var names = new Intl.DisplayNames(["bs"], { type: "region" });
      if (/^bs\b/.test(names.resolvedOptions().locale)) {
        window.intlTelInputGlobals.getCountryData().forEach(function (c) {
          var name = names.of(c.iso2.toUpperCase());
          if (name && name.toUpperCase() !== c.iso2.toUpperCase()) localizedCountries[c.iso2] = name;
        });
      }
    } catch (e) { /* no Intl.DisplayNames: use the list below */ }
    Object.keys(COUNTRY_NAMES_BS).forEach(function (k) { localizedCountries[k] = COUNTRY_NAMES_BS[k]; });
    return localizedCountries;
  }

  window.initPhoneInput = function (input) {
    if (!input || window.intlTelInputGlobals.getInstance(input)) return window.intlTelInputGlobals.getInstance(input);
    return window.intlTelInput(input, {
      initialCountry: "ba",
      preferredCountries: PREFERRED_COUNTRIES,
      // English pages: the library's own English country names.
      localizedCountries: I18n.lang === "en" ? {} : countryNames(),
      separateDialCode: true,
      autoPlaceholder: "aggressive",
      utilsScript: "/vendor/intl-tel-input/js/utils.js"
    });
  };

  /*
   * Videos that play by themselves, muted and in a loop, with no controls: <video muted loop playsinline
   * preload="none" data-src="…">. A video gets its file and plays only while it is on screen, so a phone
   * never downloads or decodes clips the visitor has not scrolled to. With reduced motion or data saver,
   * or when the browser refuses to autoplay (e.g. Low Power Mode), the clip shows its controls instead.
   * Returns the observer (call disconnect() before watching a new set), or null.
   */
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var saveData = !!(navigator.connection && navigator.connection.saveData);

  function startVideo(v) {
    if (!v.getAttribute("src")) v.src = v.getAttribute("data-src");
    if (reduceMotion || saveData) { v.controls = true; return; }
    v.muted = true;
    var p = v.play();
    if (p && p.catch) p.catch(function () { v.controls = true; });
  }

  window.loopVideos = function (videos) {
    if (!videos.length) return null;
    if (!("IntersectionObserver" in window)) { videos.forEach(startVideo); return null; }
    var watcher = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) startVideo(entry.target);
        else if (!entry.target.paused) entry.target.pause();
      });
    }, { threshold: 0.25 });
    videos.forEach(function (v) { watcher.observe(v); });
    return watcher;
  };

  /*
   * The number to send to the API, in the spaced international form ("+387 61 222 333") that
   * registration and the seed data use, so all numbers look the same in the panels.
   * The API accepts digits and spaces only, at most 21 characters; otherwise E.164 is sent.
   */
  window.phoneForApi = function (input) {
    var iti = window.intlTelInputGlobals.getInstance(input);
    if (!iti) return input.value.trim();
    var e164 = iti.getNumber();
    var utils = window.intlTelInputUtils;
    if (!utils) return e164;
    var spaced = String(iti.getNumber(utils.numberFormat.INTERNATIONAL) || "").replace(/[^\d+]+/g, " ").replace(/\s+/g, " ").trim();
    return /^\+[0-9][0-9 ]{5,19}$/.test(spaced) && spaced.replace(/\D/g, "") === e164.replace(/\D/g, "") ? spaced : e164;
  };
})();
