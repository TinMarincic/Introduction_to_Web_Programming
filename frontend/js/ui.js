/* Page chrome: header, mobile menu, scroll-to-top, animations and library defaults. */
(function () {
  "use strict";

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
    toggle.setAttribute("aria-label", open ? "Zatvori meni" : "Otvori meni");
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

  if (window.AOS) {
    window.AOS.init({ duration: 600, easing: "ease-in-out", once: true, mirror: false, disable: "phone" });
  }

  /* toastr: escape HTML in every message (names and API messages are user-controlled). */
  window.toastr.options = {
    escapeHtml: true,
    closeButton: true,
    newestOnTop: true,
    positionClass: "toast-top-right",
    timeOut: 5000,
    extendedTimeOut: 2000,
    preventDuplicates: true
  };

  /* jQuery Validation: Bootstrap 5 styling and Bosnian messages. */
  $.validator.setDefaults({
    errorElement: "div",
    errorClass: "invalid-feedback",
    ignore: ":hidden, :disabled",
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
    required: "Ovo polje je obavezno.",
    email: "Unesite ispravnu email adresu.",
    number: "Unesite broj.",
    digits: "Unesite cijeli broj.",
    min: $.validator.format("Vrijednost mora biti najmanje {0}."),
    max: $.validator.format("Vrijednost može biti najviše {0}."),
    minlength: $.validator.format("Unesite najmanje {0} znakova."),
    maxlength: $.validator.format("Unesite najviše {0} znakova.")
  });
  $.validator.addMethod("maxBytes", function (value, el, max) {
    return this.optional(el) || Utils.byteLength(value) <= max;
  }, $.validator.format("Lozinka je preduga (najviše {0} bajtova)."));
  $.validator.addMethod("phoneValid", function (value, el) {
    var iti = window.intlTelInputGlobals && window.intlTelInputGlobals.getInstance(el);
    if (!value) return this.optional(el);
    return !!iti && iti.isValidNumber();
  }, "Unesite ispravan broj telefona.");
  $.validator.addMethod("strictEmail", function (value, el) {
    return this.optional(el) || /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/.test(value);
  }, "Unesite ispravnu email adresu.");

  /* intl-tel-input defaults shared by all phone fields. */
  window.initPhoneInput = function (input) {
    if (!input || window.intlTelInputGlobals.getInstance(input)) return window.intlTelInputGlobals.getInstance(input);
    return window.intlTelInput(input, {
      initialCountry: "ba",
      preferredCountries: ["ba", "hr", "rs", "me", "si", "de", "at", "ch"],
      separateDialCode: true,
      autoPlaceholder: "aggressive",
      utilsScript: "vendor/intl-tel-input/js/utils.js"
    });
  };
})();
