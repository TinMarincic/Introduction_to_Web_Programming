/* Sign in, registration, password reset and e-mail verification. */
(function () {
  "use strict";

  var PASSWORD_RULES = { required: true, minlength: 8, maxBytes: 72 };
  var PASSWORD_MESSAGES = { minlength: "Lozinka mora imati najmanje 8 znakova." };

  function landingFor(role) {
    if (role === "admin") return "admin_panel";
    if (role === "instructor") return "instructor_panel";
    return "home";
  }

  // Pages an instructor is not offered (hidden in their menu).
  var HIDDEN_FOR = { instructor: { booking: true, contact: true, team: true } };

  /* After signing in: back to the page the visitor came from (e.g. #booking), else the role's start page. */
  function goAfterSignIn(role) {
    var target = Router.takeReturnTarget();
    var hidden = HIDDEN_FOR[role] || {};
    if (target && target.view !== "home" && !hidden[target.view] && Router.allows(target.view, role)) {
      Router.go(target.view, target.params);
      return;
    }
    Router.go(landingFor(role));
  }

  /* ---------- Sign in ---------- */

  var lastUnverifiedEmail = "";

  var signIn = {
    onCreate: function (root) {
      UI.initPasswordToggles(root);
      var $form = $("#login-form");
      $form.validate({
        rules: { username: { required: true, strictEmail: true }, password: { required: true } },
        messages: { username: { required: "Unesite email." }, password: { required: "Unesite lozinku." } }
      });

      $form.on("submit", function (e) {
        e.preventDefault();
        UI.hideAlert("#login-alert");
        $("#login-unverified").prop("hidden", true);
        if (!$form.valid()) return;

        var email = $("#login-email").val().trim().toLowerCase();
        var password = $("#login-password").val();
        UI.busy($form.find("[type=submit]"), Api.post("auth/login", { username: email, password: password }, { auth: false }), "Prijava…")
          .then(function (res) {
            if (!res || !res.token || !res.user) throw new ApiError(500, "Prijava nije uspjela.");
            Session.set(res.token, res.user);
            $form[0].reset();
            UI.toast.success("Dobrodošli, " + (res.user.name || "") + "!");
            goAfterSignIn(res.user.role);
          })
          .catch(function (err) {
            if (err.code === "email_not_verified") {
              lastUnverifiedEmail = email;
              $("#login-unverified").prop("hidden", false);
              return;
            }
            UI.showAlert("#login-alert", "danger", err.message || "Prijava nije uspjela.");
          });
      });

      $("#resend-verification").on("click", function () {
        if (!lastUnverifiedEmail) return;
        UI.busy(this, Api.post("auth/resend-verification", { email: lastUnverifiedEmail }, { auth: false }), "Slanje…")
          .then(function (res) {
            $("#login-unverified").prop("hidden", true);
            UI.showAlert("#login-alert", "success", (res && res.message) || "Ako račun postoji i nije potvrđen, poslali smo novi link.");
          })
          .catch(function (err) { UI.showAlert("#login-alert", "danger", err.message); });
      });
    },
    onReady: function () {
      if (Session.isLoggedIn()) {
        Router.go(landingFor(Session.role()));
        return;
      }
      UI.hideAlert("#login-alert");
      $("#login-unverified").prop("hidden", true);
      var v = $("#login-form").validate();
      v.resetForm();
      $("#login-form .is-invalid").removeClass("is-invalid");
    }
  };

  /* ---------- Register ---------- */

  var register = {
    onCreate: function (root) {
      UI.initPasswordToggles(root);
      var phone = document.getElementById("reg-phone");
      window.initPhoneInput(phone);

      var $form = $("#register-form");
      $form.validate({
        rules: {
          name: { required: true, maxlength: 100, normalizer: function (v) { return $.trim(v); } },
          surname: { required: true, maxlength: 100, normalizer: function (v) { return $.trim(v); } },
          email: { required: true, strictEmail: true, maxlength: 255 },
          phone: { required: true, phoneValid: true },
          password: PASSWORD_RULES
        },
        messages: {
          name: { required: "Unesite ime." },
          surname: { required: "Unesite prezime." },
          email: { required: "Unesite email." },
          phone: { required: "Unesite broj telefona." },
          password: $.extend({ required: "Unesite lozinku." }, PASSWORD_MESSAGES)
        }
      });

      $form.on("submit", function (e) {
        e.preventDefault();
        UI.hideAlert("#register-alert");
        if (!$form.valid()) return;
        var email = $("#reg-email").val().trim().toLowerCase();
        var payload = {
          name: $("#reg-name").val().trim(),
          surname: $("#reg-surname").val().trim(),
          username: email,
          phone: window.phoneForApi(phone),
          password: $("#reg-password").val()
        };
        UI.busy($form.find("[type=submit]"), Api.post("auth/register", payload, { auth: false }), "Registracija…")
          .then(function () {
            $form[0].reset();
            $("#register-done-email").text(email);
            $form.prop("hidden", true);
            $("#register-switch").prop("hidden", true);
            $("#register-done").prop("hidden", false);
          })
          .catch(function (err) {
            UI.showAlert("#register-alert", "danger", err.message || "Registracija nije uspjela.");
          });
      });
    },
    onReady: function () {
      UI.hideAlert("#register-alert");
      $("#register-form").prop("hidden", false);
      $("#register-switch").prop("hidden", false);
      $("#register-done").prop("hidden", true);
    }
  };

  /* ---------- Forgot password ---------- */

  var forgot = {
    onCreate: function () {
      var $form = $("#forgot-form");
      $form.validate({ rules: { email: { required: true, strictEmail: true } }, messages: { email: { required: "Unesite email." } } });
      $form.on("submit", function (e) {
        e.preventDefault();
        UI.hideAlert("#forgot-alert");
        if (!$form.valid()) return;
        var email = $("#forgot-email").val().trim().toLowerCase();
        UI.busy($form.find("[type=submit]"), Api.post("auth/forgot-password", { email: email }, { auth: false }), "Slanje…")
          .then(function (res) {
            $form[0].reset();
            UI.showAlert("#forgot-alert", "success",
              (res && res.message) || "Ako račun s tim emailom postoji, poslali smo link za promjenu lozinke.");
          })
          .catch(function (err) { UI.showAlert("#forgot-alert", "danger", err.message); });
      });
    },
    onReady: function () { UI.hideAlert("#forgot-alert"); }
  };

  /* ---------- Reset password (link: #reset_password/token=...) ---------- */

  var resetToken = null;

  var reset = {
    onCreate: function (root) {
      UI.initPasswordToggles(root);
      var $form = $("#reset-form");
      $form.validate({
        rules: { password: PASSWORD_RULES },
        messages: { password: $.extend({ required: "Unesite novu lozinku." }, PASSWORD_MESSAGES) }
      });
      $form.on("submit", function (e) {
        e.preventDefault();
        UI.hideAlert("#reset-alert");
        if (!$form.valid() || !resetToken) return;
        var payload = { token: resetToken, password: $("#reset-password-input").val() };
        UI.busy($form.find("[type=submit]"), Api.post("auth/reset-password", payload, { auth: false }), "Spremanje…")
          .then(function () {
            resetToken = null;
            $form[0].reset();
            var message = "Lozinka je promijenjena. Prijavite se novom lozinkom.";
            if (Session.isLoggedIn()) {
              // Ends the old session too (the page reloads on the sign-in form).
              Session.clear({ view: "sign_in", message: message, level: "success" });
              return;
            }
            UI.toast.success(message);
            Router.go("sign_in");
          })
          .catch(function (err) { UI.showAlert("#reset-alert", "danger", err.message); });
      });
    },
    onReady: function (root, params) {
      if (params && params.token) resetToken = params.token;
      UI.hideAlert("#reset-alert");
      var valid = !!resetToken && /^[A-Za-z0-9_-]{16,256}$/.test(resetToken);
      $("#reset-form").prop("hidden", !valid);
      $("#reset-invalid").prop("hidden", valid);
    }
  };

  /* ---------- E-mail verification (link: #verify_email/token=...) ---------- */

  var VERIFIED_KEY = "unisport.verifiedLink";

  function rememberVerified(token) {
    try { window.localStorage.setItem(VERIFIED_KEY, token); } catch (e) { /* not essential */ }
  }

  function wasVerified(token) {
    try { return window.localStorage.getItem(VERIFIED_KEY) === token; } catch (e) { return false; }
  }

  function verifyEmail(params) {
    var token = params && params.token;
    if (!token) {
      Router.go("home");
      return;
    }
    Router.go(Session.isLoggedIn() ? "home" : "sign_in");
    // Mail apps and link scanners often open a link twice; the second time it is already used.
    if (wasVerified(token)) {
      UI.toast.success("Email je već potvrđen. Možete se prijaviti.");
      return;
    }
    Api.post("auth/verify-email", { token: token }, { auth: false })
      .then(function () {
        rememberVerified(token);
        UI.toast.success("Email je potvrđen. Sada se možete prijaviti.");
      })
      .catch(function (err) {
        if (err.status === 0 || err.status === 429 || err.status >= 500) {
          UI.toast.error(err.message);
          return;
        }
        // Used or expired: not necessarily a problem, the account may already be confirmed.
        UI.toast.info("Ovaj link je već iskorišten ili je istekao. Ako ste email već potvrdili, samo se prijavite. " +
          "Ako niste, pri prijavi možete zatražiti novi link.");
      });
  }

  window.Pages = window.Pages || {};
  window.Pages.auth = { signIn: signIn, register: register, forgot: forgot, reset: reset, verifyEmail: verifyEmail };
})();
