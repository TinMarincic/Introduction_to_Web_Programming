/* Team: public list of instructors. */
(function () {
  "use strict";
  var esc = Utils.esc;
  var DEFAULT_PHOTO = "assets/img/team/default.jpg";

  function card(i) {
    var name = [i.name, i.surname].filter(Boolean).join(" ");
    var photo = Utils.safeUrl(i.image_url, DEFAULT_PHOTO);
    return '<article class="team-member">' +
      '<div class="pic"><img src="' + esc(photo) + '" alt="' + esc(name) + '" width="600" height="900" loading="lazy" decoding="async"></div>' +
      '<div class="member-info">' +
      "<h2>" + esc(name) + "</h2>" +
      (i.licence ? '<span class="licence">' + esc(i.licence) + "</span>" : "") +
      '<p class="role">Instruktor skijanja</p>' +
      '<a href="#booking" class="btn btn-primary btn-sm" data-hide-for="instructor">Rezervišite termin</a>' +
      "</div></article>";
  }

  function load() {
    var list = document.getElementById("team-list");
    list.innerHTML = UI.loading("Učitavanje instruktora…");
    Api.get("instructors", { auth: false }).then(function (instructors) {
      if (!Array.isArray(instructors) || !instructors.length) {
        list.innerHTML = UI.empty("Trenutno nema instruktora za prikaz.");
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
      list.innerHTML = UI.errorState(err.message || "Nije moguće učitati instruktore.");
    });
  }

  function onCreate(root) {
    $(root).on("click", "[data-action=retry]", load);
  }

  window.Pages = window.Pages || {};
  window.Pages.team = { onCreate: onCreate, onReady: load };
})();
