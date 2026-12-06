/* Services: static description plus prices from the API. */
(function () {
  "use strict";
  var esc = Utils.esc;

  var UNIT = { ski_school: "sedmica", private_instruction: "sat" };

  function priceHtml(s) {
    var price = s.price === null || s.price === undefined || s.price === "" ? null : Number(s.price);
    if (price === null || !isFinite(price)) return '<p class="price price-request">Cijena na upit</p>';
    var unit = UNIT[s.category];
    return '<p class="price"><span class="amount">' + esc(price) + '</span> <span class="currency">KM</span>' +
      (unit ? '<span class="unit"> / ' + esc(unit) + "</span>" : "") + "</p>";
  }

  function card(s) {
    var cta = s.category === "private_instruction" || s.category === "ski_school"
      ? '<a href="#booking" class="btn btn-outline-primary btn-sm">Rezerviši</a>' : "";
    return '<article class="pricing-item">' +
      "<h3>" + esc(s.name) + "</h3>" + priceHtml(s) +
      (s.description ? '<p class="desc">' + esc(s.description) + "</p>" : "") +
      cta + "</article>";
  }

  var NIGHT_CARD = '<article class="pricing-item pricing-item-muted">' +
    "<h3>Noćno skijanje</h3>" +
    '<p class="price price-request">Cijena na upit</p>' +
    '<p class="desc">Minimalno 2 sata. Rezervacije samo telefonom.</p>' +
    '<a href="tel:+38761337548" class="btn btn-outline-primary btn-sm"><i class="bi bi-telephone me-1" aria-hidden="true"></i>Pozovite</a>' +
    "</article>";

  function load() {
    var box = document.getElementById("pricing-cards");
    box.innerHTML = UI.loading("Učitavanje cijena…");
    Api.get("api/services", { auth: false }).then(function (services) {
      var list = Array.isArray(services) ? services.slice() : [];
      var order = { ski_school: 0, private_instruction: 1, other: 2 };
      list.sort(function (a, b) { return (order[a.category] ?? 3) - (order[b.category] ?? 3) || a.id - b.id; });
      box.innerHTML = list.map(card).join("") + NIGHT_CARD;
    }).catch(function (err) {
      box.innerHTML = UI.errorState(err.message || "Nije moguće učitati cijene.");
    });
  }

  function onCreate(root) {
    $(root).on("click", "[data-action=retry]", load);
  }

  window.Pages = window.Pages || {};
  window.Pages.services = { onCreate: onCreate, onReady: load };
})();
