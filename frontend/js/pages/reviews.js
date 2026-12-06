/* Reviews: public list; users with at least one booking can add one. */
(function () {
  "use strict";
  var esc = Utils.esc;

  function stars(grade) {
    var g = Math.max(0, Math.min(5, parseInt(grade, 10) || 0));
    var html = "";
    for (var i = 1; i <= 5; i++) {
      html += '<i class="bi ' + (i <= g ? "bi-star-fill" : "bi-star") + '" aria-hidden="true"></i>';
    }
    return '<div class="stars" role="img" aria-label="Ocjena ' + g + ' od 5">' + html + "</div>";
  }

  function card(r) {
    var note = (r.note || "").trim();
    return '<article class="review-item">' +
      "<header><h2>" + esc(r.user_full_name || "Polaznik") + "</h2>" +
      (r.created_at ? '<time datetime="' + esc(String(r.created_at).slice(0, 10)) + '">' + esc(Utils.formatDate(r.created_at)) + "</time>" : "") +
      "</header>" + stars(r.grade) +
      (note ? '<blockquote><p>' + esc(note) + "</p></blockquote>" : "") +
      "</article>";
  }

  function loadReviews() {
    var list = document.getElementById("review-list");
    list.innerHTML = UI.loading("Učitavanje recenzija…");
    return Api.get("reviews", { auth: false }).then(function (reviews) {
      if (!Array.isArray(reviews) || !reviews.length) {
        list.innerHTML = UI.empty("Još nema recenzija.");
        return;
      }
      reviews.sort(function (a, b) { return String(b.created_at || "").localeCompare(String(a.created_at || "")) || (b.id - a.id); });
      list.innerHTML = reviews.map(card).join("");
    }).catch(function (err) {
      list.innerHTML = UI.errorState(err.message || "Nije moguće učitati recenzije.");
    });
  }

  function checkCanReview() {
    var box = document.getElementById("add-review-container");
    box.hidden = true;
    if (!Session.hasRole("user")) return;
    Api.get("me/can-review").then(function (res) {
      box.hidden = !(res && res.can_review);
    }).catch(function () { box.hidden = true; });
  }

  function onCreate(root) {
    $(root).on("click", "[data-action=retry]", loadReviews);

    var $form = $("#review-form");
    $form.validate({
      rules: { grade: { required: true }, note: { maxlength: 500 } },
      messages: { grade: "Izaberite ocjenu." },
      errorPlacement: function (error, el) { el.closest(".field").append(error); }
    });

    $("#review-note").on("input", function () {
      $("#review-note-count").text(this.value.length);
    });

    $form.on("submit", function (e) {
      e.preventDefault();
      if (!$form.valid()) return;
      var payload = {
        grade: parseInt($form.find("input[name=grade]:checked").val(), 10),
        note: $("#review-note").val().trim()
      };
      UI.busy($form.find("[type=submit]"), Api.post("reviews", payload), "Objavljivanje…").then(function () {
        UI.toast.success("Hvala na recenziji!");
        UI.modal("addReviewModal").hide();
        $form[0].reset();
        $("#review-note-count").text("0");
        loadReviews();
        checkCanReview();
      }).catch(function (err) { Api.report(err, "Recenziju nije moguće objaviti."); });
    });
  }

  function onReady() {
    loadReviews();
    checkCanReview();
  }

  window.Pages = window.Pages || {};
  window.Pages.reviews = { onCreate: onCreate, onReady: onReady };
})();
