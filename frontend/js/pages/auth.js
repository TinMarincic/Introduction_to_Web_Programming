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
            Router.go(landingFor(res.user.role));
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
        messages: { password: PASSWORD_MESSAGES }
      });

      $form.on("submit", function (e) {
        e.preventDefault();
        UI.hideAlert("#register-alert");
        if (!$form.valid()) return;
        var iti = window.intlTelInputGlobals.getInstance(phone);
        var email = $("#reg-email").val().trim().toLowerCase();
        var payload = {
          name: $("#reg-name").val().trim(),
          surname: $("#reg-surname").val().trim(),
          username: email,
          phone: iti ? iti.getNumber() : phone.value.trim(),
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
      $form.validate({ rules: { email: { required: true, strictEmail: true } } });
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
      $form.validate({ rules: { password: PASSWORD_RULES }, messages: { password: PASSWORD_MESSAGES } });
      $form.on("submit", function (e) {
        e.preventDefault();
        UI.hideAlert("#reset-alert");
        if (!$form.valid() || !resetToken) return;
        var payload = { token: resetToken, password: $("#reset-password-input").val() };
        UI.busy($form.find("[type=submit]"), Api.post("auth/reset-password", payload, { auth: false }), "Spremanje…")
          .then(function () {
            resetToken = null;
            $form[0].reset();
            UI.toast.success("Lozinka je promijenjena. Prijavite se novom lozinkom.");
            Session.clear();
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

  function verifyEmail(params) {
    var token = params && params.token;
    if (!token) {
      Router.go("home");
      return;
    }
    Router.go("sign_in");
    Api.post("auth/verify-email", { token: token }, { auth: false })
      .then(function () {
        UI.toast.success("Email je potvrđen. Sada se možete prijaviti.");
      })
      .catch(function (err) {
        UI.toast.error(err.status === 0 ? err.message : "Link za potvrdu nije važeći ili je istekao. Prijavite se da biste dobili novi.");
      });
  }

  window.Pages = window.Pages || {};
  window.Pages.auth = { signIn: signIn, register: register, forgot: forgot, reset: reset, verifyEmail: verifyEmail };
})();
