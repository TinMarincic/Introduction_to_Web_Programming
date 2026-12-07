/* Sign in, registration, password reset and e-mail verification. */
(function () {
  "use strict";

  var t = I18n.t;
  var PASSWORD_RULES = { required: true, minlength: 8, maxBytes: 72 };
  var PASSWORD_MESSAGES = {
    minlength: t("Lozinka mora imati najmanje 8 znakova."),
    maxBytes: t("Lozinka je preduga (najviše 72 znaka).")
  };

  /*
   * Show-password buttons back to "hidden": on every visit and when a form is submitted, so the
   * field is type="password" when the browser or a password manager looks at the submitted form.
   */
  function hidePasswords(root) {
    $(root).find(".password-toggle").each(function () {
      var input = document.querySelector(this.getAttribute("data-target"));
      if (input) input.type = "password";
      this.setAttribute("aria-pressed", "false");
      this.setAttribute("aria-label", t("Prikaži lozinku"));
      $(this).find("i").addClass("bi-eye").removeClass("bi-eye-slash");
    });
  }

  function initPasswords(root) {
    UI.initPasswordToggles(root);
    // Capture phase: runs before any submit handler, including jQuery Validation's.
    $(root).find("form").each(function () {
      var form = this;
      form.addEventListener("submit", function () { hidePasswords(form); }, true);
    });
  }

  /* Puts a server message under the field it is about; it goes away once the field is changed. */
  function showFieldError($form, name, message) {
    var v = $form.validate();
    var errors = {};
    errors[name] = message;
    v.showErrors(errors);
    v.invalid[name] = true;
    $form.find('[name="' + name + '"]').trigger("focus");
  }

  /*
   * The address typed on the forgot-password page, so the reset page can tell password managers
   * which account the new password is for. Kept for as long as the link is valid (1 hour).
   */
  var RESET_EMAIL_KEY = "unisport.resetEmail";
  var RESET_EMAIL_TTL_MS = 60 * 60 * 1000;
  var EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

  function rememberResetEmail(email) {
    try {
      window.localStorage.setItem(RESET_EMAIL_KEY, JSON.stringify({ email: email, at: Date.now() }));
    } catch (e) { /* not essential */ }
  }

  function storedResetEmail() {
    try {
      var saved = JSON.parse(window.localStorage.getItem(RESET_EMAIL_KEY) || "null");
      if (saved && typeof saved.email === "string" && Date.now() - saved.at < RESET_EMAIL_TTL_MS) return saved.email;
    } catch (e) { /* not essential */ }
    return "";
  }

  function forgetResetEmail() {
    try { window.localStorage.removeItem(RESET_EMAIL_KEY); } catch (e) { /* not essential */ }
  }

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
  var lockTimer = null;

  /* After a 429 the button stays off until the wait the API asked for is over (another tap would only repeat the error). */
  function lockSubmit($button, retryAfter) {
    var seconds = parseInt(retryAfter, 10);
    if (!isFinite(seconds) || seconds <= 0) seconds = 60;
    seconds = Math.min(seconds, 3600);
    clearTimeout(lockTimer);
    $button.prop("disabled", true);
    lockTimer = setTimeout(function () {
      lockTimer = null;
      $button.prop("disabled", false);
    }, seconds * 1000);
  }

  var signIn = {
    onCreate: function (root) {
      initPasswords(root);
      var $form = $("#login-form");
      $form.validate({
        rules: { username: { required: true, strictEmail: true }, password: { required: true } },
        messages: { username: { required: t("Unesite email.") }, password: { required: t("Unesite lozinku.") } }
      });

      $form.on("submit", function (e) {
        e.preventDefault();
        UI.hideAlert("#login-alert");
        $("#login-unverified").prop("hidden", true);
        if (!$form.valid()) return;

        var email = $("#login-email").val().trim().toLowerCase();
        var password = $("#login-password").val();
        UI.busy($form.find("[type=submit]"), Api.post("auth/login", { username: email, password: password }, { auth: false }), t("Prijava…"))
          .then(function (res) {
            if (!res || !res.token || !res.user) throw new ApiError(500, t("Prijava nije uspjela."));
            Session.set(res.token, res.user);
            $form[0].reset();
            UI.toast.success(t("Dobrodošli, {name}!", { name: res.user.name || "" }));
            goAfterSignIn(res.user.role);
          })
          .catch(function (err) {
            if (err.code === "email_not_verified") {
              lastUnverifiedEmail = email;
              $("#login-unverified").prop("hidden", false);
              return;
            }
            UI.showAlert("#login-alert", "danger", err.message || t("Prijava nije uspjela."));
            if (err.status === 429) {
              lockSubmit($form.find("[type=submit]"), err.retryAfter);
              return;
            }
            // The busy button lost the focus: give it back to the form.
            var $password = $("#login-password");
            if (err.status === 401) $password.val("");
            $password.trigger("focus");
          });
      });

      $("#resend-verification").on("click", function () {
        if (!lastUnverifiedEmail) return;
        UI.busy(this, Api.post("auth/resend-verification", I18n.withLang({ email: lastUnverifiedEmail }), { auth: false }), t("Slanje…"))
          .then(function (res) {
            $("#login-unverified").prop("hidden", true);
            UI.showAlert("#login-alert", "success", I18n.serverText(res && res.message, t("Ako račun postoji i nije potvrđen, poslali smo novi link.")));
          })
          .catch(function (err) { UI.showAlert("#login-alert", "danger", err.message); });
      });
    },
    onReady: function (root, params) {
      if (Session.isLoggedIn()) {
        Router.go(landingFor(Session.role()));
        return;
      }
      UI.hideAlert("#login-alert");
      $("#login-unverified").prop("hidden", true);
      hidePasswords(root);
      var v = $("#login-form").validate();
      v.resetForm();
      $("#login-form .is-invalid").removeClass("is-invalid");
      // After a password reset: the account's address is filled in, the new password is next.
      if (params && params.email && EMAIL_RE.test(params.email)) {
        $("#login-email").val(params.email);
        $("#login-password").val("").trigger("focus");
      }
    }
  };

  /* ---------- Register ---------- */

  /*
   * The register field a server error is about (the API sends a code and a Bosnian message, no field name).
   * null: a general error, shown in the alert above the form.
   */
  function registerFieldFor(err) {
    if (err.code === "phone_taken") return "phone";
    if (err.status !== 400 || err.code !== "validation") return null;
    // The API's own (Bosnian) message: err.message is translated on English pages.
    var m = (err.data && typeof err.data.error === "string" && err.data.error) || err.message || "";
    if (/telefon/i.test(m)) return "phone";
    if (/email/i.test(m)) return "email";
    if (/lozink/i.test(m)) return "password";
    if (/"Prezime"/.test(m)) return "surname";
    if (/"Ime"/.test(m)) return "name";
    return null;
  }

  var register = {
    onCreate: function (root) {
      initPasswords(root);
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
          name: { required: t("Unesite ime.") },
          surname: { required: t("Unesite prezime.") },
          email: { required: t("Unesite email.") },
          phone: { required: t("Unesite broj telefona.") },
          password: $.extend({ required: t("Unesite lozinku.") }, PASSWORD_MESSAGES)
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
        UI.busy($form.find("[type=submit]"), Api.post("auth/register", I18n.withLang(payload), { auth: false }), t("Registracija…"))
          .then(function () {
            $form[0].reset();
            $("#register-done-email").text(email);
            $form.prop("hidden", true);
            $("#register-switch").prop("hidden", true);
            $("#register-done").prop("hidden", false);
          })
          .catch(function (err) {
            var field = registerFieldFor(err);
            if (field) {
              showFieldError($form, field, err.message);
              return;
            }
            UI.showAlert("#register-alert", "danger", err.message || t("Registracija nije uspjela."));
          });
      });
    },
    onReady: function (root) {
      hidePasswords(root);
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
      $form.validate({ rules: { email: { required: true, strictEmail: true } }, messages: { email: { required: t("Unesite email.") } } });
      $form.on("submit", function (e) {
        e.preventDefault();
        UI.hideAlert("#forgot-alert");
        if (!$form.valid()) return;
        var email = $("#forgot-email").val().trim().toLowerCase();
        UI.busy($form.find("[type=submit]"), Api.post("auth/forgot-password", I18n.withLang({ email: email }), { auth: false }), t("Slanje…"))
          .then(function (res) {
            rememberResetEmail(email);
            $form[0].reset();
            // The confirmation takes the form's place, so it does not look as if it should be sent again.
            $form.prop("hidden", true);
            UI.showAlert("#forgot-alert", "success",
              I18n.serverText(res && res.message, t("Ako račun s tim emailom postoji, poslali smo link za promjenu lozinke.")));
          })
          .catch(function (err) { UI.showAlert("#forgot-alert", "danger", err.message); });
      });
    },
    onReady: function () {
      UI.hideAlert("#forgot-alert");
      $("#forgot-form").prop("hidden", false);
    }
  };

  /* ---------- Reset password (link: #reset_password/token=...) ---------- */

  var TOKEN_RE = /^[A-Za-z0-9_-]{16,256}$/;
  var resetToken = null;
  var resetEmail = "";

  /* Used, expired or missing link: the form gives way to "Zatražite novi link". */
  function showResetInvalid() {
    resetToken = null;
    var $form = $("#reset-form");
    $form[0].reset();
    $form.validate().resetForm();
    $form.find(".is-invalid").removeClass("is-invalid").removeAttr("aria-invalid");
    UI.hideAlert("#reset-alert");
    $form.prop("hidden", true);
    $("#reset-invalid").prop("hidden", false);
  }

  var reset = {
    onCreate: function (root) {
      initPasswords(root);
      var $form = $("#reset-form");
      $form.validate({
        rules: { password: PASSWORD_RULES },
        messages: { password: $.extend({ required: t("Unesite novu lozinku.") }, PASSWORD_MESSAGES) }
      });
      $form.on("submit", function (e) {
        e.preventDefault();
        hidePasswords(root);
        UI.hideAlert("#reset-alert");
        // Every path below shows something: the link state, a field error, the busy button or an alert.
        if (!resetToken) {
          showResetInvalid();
          return;
        }
        if (!$form.valid()) {
          $("#reset-password-input").trigger("focus");
          return;
        }
        var payload = { token: resetToken, password: $("#reset-password-input").val() };
        UI.busy($form.find("[type=submit]"), Api.post("auth/reset-password", payload, { auth: false }), t("Spremanje…"))
          .then(function () {
            var email = resetEmail;
            resetToken = null;
            resetEmail = "";
            forgetResetEmail();
            $form[0].reset();
            var message = t("Lozinka je promijenjena. Prijavite se novom lozinkom.");
            if (Session.isLoggedIn()) {
              // Ends the old session too (the page reloads on the sign-in form).
              Session.clear({ view: "sign_in", message: message, level: "success" });
              return;
            }
            UI.toast.success(message);
            Router.go("sign_in", email ? { email: email } : {});
          })
          .catch(function (err) {
            if (err.code === "invalid_token") {
              showResetInvalid();
              return;
            }
            if (err.status === 400 && err.code === "validation") {
              showFieldError($form, "password", err.message);
              return;
            }
            UI.showAlert("#reset-alert", "danger", err.message);
          });
      });
    },
    onReady: function (root, params) {
      params = params || {};
      // Only the link in the address bar counts: never a token left from an earlier visit.
      resetToken = typeof params.token === "string" && TOKEN_RE.test(params.token) ? params.token : null;
      var linkEmail = typeof params.email === "string" ? params.email.trim().toLowerCase() : "";
      resetEmail = EMAIL_RE.test(linkEmail) ? linkEmail : storedResetEmail();

      var $form = $("#reset-form");
      $form[0].reset();
      $("#reset-username").val(resetEmail).prop("disabled", !resetEmail);
      hidePasswords(root);
      $form.validate().resetForm();
      $form.find(".is-invalid").removeClass("is-invalid").removeAttr("aria-invalid");
      UI.hideAlert("#reset-alert");
      $form.prop("hidden", !resetToken);
      $("#reset-invalid").prop("hidden", !!resetToken);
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
      UI.toast.success(t("Email je već potvrđen. Možete se prijaviti."));
      return;
    }
    Api.post("auth/verify-email", { token: token }, { auth: false })
      .then(function () {
        rememberVerified(token);
        UI.toast.success(t("Email je potvrđen. Sada se možete prijaviti."));
      })
      .catch(function (err) {
        if (err.status === 0 || err.status === 429 || err.status >= 500) {
          UI.toast.error(err.message);
          return;
        }
        // Used or expired: not necessarily a problem, the account may already be confirmed.
        UI.toast.info(t("Ovaj link je već iskorišten ili je istekao. Ako ste email već potvrdili, samo se prijavite. Ako niste, pri prijavi možete zatražiti novi link."));
      });
  }

  window.Pages = window.Pages || {};
  window.Pages.auth = { signIn: signIn, register: register, forgot: forgot, reset: reset, verifyEmail: verifyEmail };
})();
