/* English page (/en/): static text plus the current prices from the API, in English. */
(function () {
  "use strict";
  var esc = Utils.esc;

  /*
   * One card per kind of service with its lowest price ("from" when the prices differ), as the
   * home page does. The block stays hidden while loading, when the API has no such services and when
   * it fails: the text around it still explains the lessons and the ski school.
   */
  var KINDS = [
    { category: "private_instruction", eyebrow: "All season", title: "Private ski lessons", unit: "hour",
      link: "#booking/type=privateInstruction", desc: "Booked by the hour with an instructor of your choice." },
    { category: "ski_school", eyebrow: "Every January", title: "January ski school", unit: "week",
      link: "#booking/type=skiSchool", desc: null }
  ];
  var LEVELS = { "početnik": "beginners", napredni: "advanced skiers" };

  function priceOf(s) {
    if (s.price === null || s.price === undefined || s.price === "") return null;
    var p = Number(s.price);
    return isFinite(p) ? p : null;
  }

  function card(kind, services) {
    var prices = services.map(priceOf).filter(function (p) { return p !== null; });
    var min = prices.length ? Math.min.apply(null, prices) : null;
    var from = prices.some(function (p) { return p !== min; });
    var price = min === null
      ? '<p class="price price-request">Price on request</p>'
      : '<p class="price">' + (from ? '<span class="unit">from </span>' : "") + '<span class="amount">' + esc(min) +
        '</span> <span class="currency">KM</span><span class="unit"> per ' + esc(kind.unit) + "</span></p>";
    var desc = kind.desc;
    if (kind.category === "ski_school") {
      var levels = [];
      services.forEach(function (s) {
        var l = LEVELS[s.ski_level];
        if (l && levels.indexOf(l) === -1) levels.push(l);
      });
      desc = levels.length ? "For " + levels.join(" and ") + "." : "";
    }
    return '<article class="pricing-item">' +
      '<span class="pricing-level">' + esc(kind.eyebrow) + "</span>" +
      "<h3>" + esc(kind.title) + "</h3>" + price +
      (desc ? '<p class="desc">' + esc(desc) + "</p>" : "") +
      '<a href="' + esc(kind.link) + '" class="btn btn-outline-primary">Book</a>' +
      "</article>";
  }

  function loadPrices() {
    var block = document.getElementById("en-prices");
    var box = document.getElementById("en-prices-cards");
    return Api.get("api/services", { auth: false }).then(function (services) {
      var list = Array.isArray(services) ? services.filter(Boolean) : [];
      var html = KINDS.map(function (kind) {
        var ofKind = list.filter(function (s) { return s.category === kind.category; });
        return ofKind.length ? card(kind, ofKind) : "";
      }).join("");
      box.innerHTML = html;
      block.hidden = !html;
    }).catch(function () {
      block.hidden = true;
    });
  }

  window.Pages = window.Pages || {};
  window.Pages.en = { onReady: loadPrices };
})();
