/* Contact form (logged-in users; the API rate-limits it). */
(function () {
  "use strict";
  var t = I18n.t;

  function onCreate() {
    var $form = $("#contact-form");
    $form.validate({
      rules: { subject: { required: true, maxlength: 150 }, message: { required: true, maxlength: 5000 } },
      messages: { subject: { required: t("Unesite predmet poruke.") }, message: { required: t("Unesite poruku.") } }
    });

    $form.on("submit", function (e) {
      e.preventDefault();
      UI.hideAlert("#contact-result");
      if (!$form.valid()) return;
      var payload = {
        subject: $("#contact-subject").val().trim(),
        message: $("#contact-message").val().trim()
      };
      UI.busy($form.find("[type=submit]"), Api.post("contact", I18n.withLang(payload)), t("Slanje…")).then(function () {
        $form[0].reset();
        UI.showAlert("#contact-result", "success", t("Poruka je poslana. Hvala, javit ćemo vam se uskoro!"));
      }).catch(function (err) {
        if (err.handled) return;
        UI.showAlert("#contact-result", "danger", err.message || t("Poruku nije moguće poslati."));
      });
    });
  }

  function onReady() {
    var loggedIn = Session.isLoggedIn();
    document.getElementById("contact-form").hidden = !loggedIn;
    document.getElementById("contact-login").hidden = loggedIn;
    UI.hideAlert("#contact-result");
  }

  window.Pages = window.Pages || {};
  window.Pages.contact = { onCreate: onCreate, onReady: onReady };
})();
