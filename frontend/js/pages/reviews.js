/* Reviews: public list; users with at least one booking can add one. */
(function () {
  "use strict";
  var esc = Utils.esc;
  var t = I18n.t;

  function stars(grade) {
    var g = Math.max(0, Math.min(5, parseInt(grade, 10) || 0));
    var html = "";
    for (var i = 1; i <= 5; i++) {
      html += '<i class="bi ' + (i <= g ? "bi-star-fill" : "bi-star") + '" aria-hidden="true"></i>';
    }
    return '<div class="stars" role="img" aria-label="' + esc(t("Ocjena {grade} od 5", { grade: g })) + '">' + html + "</div>";
  }

  // After posting, the button stays hidden for this visit (the API allows a few reviews a day).
  var postedThisVisit = false;

  /* heading: "h2" on this page, "h3" where the cards sit under a section heading (home). */
  function card(r, isAdmin, heading) {
    var note = (r.note || "").trim();
    var author = r.user_full_name || t("Polaznik");
    var h = heading === "h3" ? "h3" : "h2";
    return '<article class="review-item">' +
      "<header><" + h + ">" + esc(author) + "</" + h + ">" +
      (r.created_at ? '<time datetime="' + esc(String(r.created_at).slice(0, 10)) + '">' + esc(Utils.formatDate(r.created_at)) + "</time>" : "") +
      "</header>" + stars(r.grade) +
      // Reviews are shown as written, mostly in Bosnian: marked so on English pages (screen readers).
      (note ? "<blockquote" + (I18n.lang === "en" ? ' lang="bs"' : "") + "><p>" + esc(note) + "</p></blockquote>" : "") +
      (isAdmin && r.id !== undefined && r.id !== null
        ? '<button type="button" class="btn btn-outline-danger btn-sm review-delete" data-action="delete-review" data-id="' + esc(r.id) +
          '" data-author="' + esc(author) + '"><i class="bi bi-trash me-1" aria-hidden="true"></i>Obriši</button>'
        : "") +
      "</article>";
  }

  function newestFirst(a, b) {
    return String(b.created_at || "").localeCompare(String(a.created_at || "")) || (b.id - a.id);
  }

  function loadReviews() {
    var list = document.getElementById("review-list");
    list.innerHTML = UI.loading(t("Učitavanje recenzija…"));
    return Api.get("reviews", { auth: false }).then(function (reviews) {
      if (!Array.isArray(reviews) || !reviews.length) {
        list.innerHTML = UI.empty(t("Još nema recenzija."));
        return;
      }
      reviews.sort(newestFirst);
      var isAdmin = Session.hasRole("admin");
      list.innerHTML = reviews.map(function (r) { return card(r, isAdmin); }).join("");
    }).catch(function (err) {
      list.innerHTML = UI.errorState(err.message || t("Nije moguće učitati recenzije."));
    });
  }

  function checkCanReview() {
    var box = document.getElementById("add-review-container");
    box.hidden = true;
    if (!Session.hasRole("user") || postedThisVisit) return;
    Api.get("me/can-review").then(function (res) {
      box.hidden = !(res && res.can_review);
    }).catch(function () { box.hidden = true; });
  }

  function onCreate(root) {
    $(root).on("click", "[data-action=retry]", loadReviews);

    // Moderation: the admin can remove a review (DELETE /reviews/{id}).
    $(root).on("click", "[data-action=delete-review]", function () {
      var id = this.getAttribute("data-id");
      var author = this.getAttribute("data-author") || "";
      UI.confirm("Obrisati recenziju koju je napisao/la " + author + "? Ova radnja se ne može poništiti.", { confirmText: "Obriši", title: "Brisanje recenzije" })
        .then(function (ok) {
          if (!ok) return;
          Api.del("reviews/" + encodeURIComponent(id)).then(function () {
            UI.toast.success("Recenzija je obrisana.");
            loadReviews();
          }).catch(function (err) { Api.report(err, "Recenziju nije moguće obrisati."); });
        });
    });

    var $form = $("#review-form");
    $form.validate({
      rules: { grade: { required: true }, note: { maxlength: 500 } },
      messages: { grade: t("Izaberite ocjenu.") },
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
      UI.busy($form.find("[type=submit]"), Api.post("reviews", payload), t("Objavljivanje…")).then(function () {
        UI.toast.success(t("Hvala na recenziji!"));
        UI.modal("addReviewModal").hide();
        $form[0].reset();
        $("#review-note-count").text("0");
        postedThisVisit = true;
        loadReviews();
        checkCanReview();
      }).catch(function (err) { Api.report(err, t("Recenziju nije moguće objaviti.")); });
    });
  }

  function onReady() {
    loadReviews();
    checkCanReview();
  }

  window.Pages = window.Pages || {};
  // card and newestFirst are also used by the newest reviews on the home page.
  window.Pages.reviews = { onCreate: onCreate, onReady: onReady, card: card, newestFirst: newestFirst };
})();
