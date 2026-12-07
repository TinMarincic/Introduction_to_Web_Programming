/* Team: public list of instructors. */
(function () {
  "use strict";
  var esc = Utils.esc;
  var t = I18n.t;
  // Neutral placeholder for instructors without a photo (also used if a photo fails to load).
  var DEFAULT_PHOTO = "/assets/img/team/default.svg";

  function card(i) {
    var name = [i.name, i.surname].filter(Boolean).join(" ");
    var photo = Utils.safeUrl(i.image_url, DEFAULT_PHOTO);
    return '<article class="team-member">' +
      '<div class="pic"><img src="' + esc(photo) + '" alt="' + esc(name) + '" width="400" height="500" loading="lazy" decoding="async"></div>' +
      '<div class="member-info">' +
      "<h2>" + esc(name) + "</h2>" +
      (i.licence ? '<span class="licence">' + esc(I18n.content(i.licence)) + "</span>" : "") +
      '<a href="#booking/instructor=' + esc(encodeURIComponent(String(i.id))) + '" class="btn btn-outline-primary btn-sm" data-hide-for="instructor"' +
      ' aria-label="' + esc(t("Rezervišite termin kod: {name}", { name: name })) + '"><span class="label-long">' + esc(t("Rezervišite termin")) +
      '</span><span class="label-short">' + esc(t("Rezervišite")) + "</span></a>" +
      "</div></article>";
  }

  function load() {
    var list = document.getElementById("team-list");
    list.innerHTML = UI.loading(t("Učitavanje instruktora…"));
    Api.get("instructors", { auth: false }).then(function (instructors) {
      if (!Array.isArray(instructors) || !instructors.length) {
        list.innerHTML = UI.empty(t("Trenutno nema instruktora za prikaz."));
        return;
      }
      list.innerHTML = instructors.map(card).join("");
      list.querySelectorAll("img").forEach(function (img) {
        img.addEventListener("error", function onErr() {
          img.removeEventListener("error", onErr);
          img.src = DEFAULT_PHOTO;
        });
      });
      if (Session.hasRole("instructor")) list.querySelectorAll("[data-hide-for=instructor]").forEach(function (b) { b.hidden = true; });
    }).catch(function (err) {
      list.innerHTML = UI.errorState(err.message || t("Nije moguće učitati instruktore."));
    });
  }

  function onCreate(root) {
    $(root).on("click", "[data-action=retry]", load);
  }

  window.Pages = window.Pages || {};
  window.Pages.team = { onCreate: onCreate, onReady: load };
})();
