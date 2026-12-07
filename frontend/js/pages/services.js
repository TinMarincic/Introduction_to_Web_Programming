/* Services: static description plus prices and ski-school weeks from the API. */
(function () {
  "use strict";
  var esc = Utils.esc;
  var t = I18n.t;

  var UNIT = { ski_school: t("sedmica"), private_instruction: t("sat") };
  var LEVELS = { "početnik": { label: t("Početnici"), order: 0 }, napredni: { label: t("Napredni"), order: 1 } };
  var CATEGORY_ORDER = { ski_school: 0, private_instruction: 1, other: 2 };

  function priceHtml(s) {
    var price = s.price === null || s.price === undefined || s.price === "" ? null : Number(s.price);
    if (price === null || !isFinite(price)) return '<p class="price price-request">' + esc(t("Cijena na upit")) + "</p>";
    var unit = UNIT[s.category];
    return '<p class="price"><span class="amount">' + esc(price) + '</span> <span class="currency">KM</span>' +
      (unit ? '<span class="unit"> / ' + esc(unit) + "</span>" : "") + "</p>";
  }

  function bookingLink(s) {
    if (s.category === "ski_school") {
      return "#booking/type=skiSchool" + (LEVELS[s.ski_level] ? "&level=" + encodeURIComponent(s.ski_level) : "");
    }
    if (s.category === "private_instruction") return "#booking/service=" + encodeURIComponent(String(s.id));
    return null;
  }

  function card(s) {
    var link = bookingLink(s);
    var level = s.category === "ski_school" && LEVELS[s.ski_level] ? LEVELS[s.ski_level].label : "";
    return '<article class="pricing-item">' +
      (level ? '<span class="pricing-level">' + esc(level) + "</span>" : '<span class="pricing-level is-empty" aria-hidden="true">&nbsp;</span>') +
      "<h3>" + esc(I18n.content(s.name)) + "</h3>" + priceHtml(s) +
      (s.description ? '<p class="desc">' + esc(I18n.content(s.description)) + "</p>" : "") +
      (link ? '<a href="' + esc(link) + '" class="btn btn-outline-primary">' + esc(t("Rezervišite")) + "</a>" : "") +
      "</article>";
  }

  function loadPrices() {
    var box = document.getElementById("pricing-cards");
    box.innerHTML = UI.loading(t("Učitavanje cijena…"));
    return Api.get("api/services", { auth: false }).then(function (services) {
      var list = Array.isArray(services) ? services.slice() : [];
      list.sort(function (a, b) {
        var ca = CATEGORY_ORDER[a.category], cb = CATEGORY_ORDER[b.category];
        var la = LEVELS[a.ski_level] ? LEVELS[a.ski_level].order : 2, lb = LEVELS[b.ski_level] ? LEVELS[b.ski_level].order : 2;
        return (ca === undefined ? 3 : ca) - (cb === undefined ? 3 : cb) || la - lb || a.id - b.id;
      });
      box.innerHTML = list.length ? list.map(card).join("") : UI.empty(t("Cijene će uskoro biti objavljene."));
    }).catch(function (err) {
      box.innerHTML = UI.errorState(err.message || t("Nije moguće učitati cijene."));
    });
  }

  /* "04.–08.01." (same month) or "29.01.–02.02." */
  function shortRange(start, end) {
    var a = Utils.parseIsoDate(start), b = Utils.parseIsoDate(end);
    if (!a || !b) return "";
    if (I18n.lang === "en") {
      // "4–8 Jan", "29 Jan–2 Feb"
      var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      return a.getDate() + (a.getMonth() === b.getMonth() ? "" : " " + months[a.getMonth()]) + "–" + b.getDate() + " " + months[b.getMonth()];
    }
    var tail = Utils.pad(b.getDate()) + "." + Utils.pad(b.getMonth() + 1) + ".";
    return a.getMonth() === b.getMonth()
      ? Utils.pad(a.getDate()) + ".–" + tail
      : Utils.pad(a.getDate()) + "." + Utils.pad(a.getMonth() + 1) + ".–" + tail;
  }

  /* The ski-school schedule and group size come from the weeks the admin has opened. */
  function loadSchedule() {
    var text = document.getElementById("school-schedule");
    var capacity = document.getElementById("school-capacity");
    return Api.get("ski-school/weeks", { auth: false }).then(function (weeks) {
      weeks = (Array.isArray(weeks) ? weeks : []).filter(function (w) { return w && w.start_date && w.end_date; })
        .sort(function (a, b) { return String(a.start_date).localeCompare(String(b.start_date)); });
      if (!weeks.length) {
        text.textContent = t("Termini za sljedeću sezonu bit će objavljeni uskoro.");
        capacity.hidden = true;
        return;
      }
      var n = weeks.length;
      var ranges = weeks.map(function (w) { return shortRange(w.start_date, w.end_date); });
      var year = String(weeks[n - 1].end_date).slice(0, 4);
      var list = ranges.length > 1 ? ranges.slice(0, -1).join(", ") + t(" i ") + ranges[n - 1] : ranges[0];
      var count = n === 1 ? t("Jedan sedmični termin") : n + " " + Utils.plural(n, "sedmični termin", "sedmična termina", "sedmičnih termina");
      text.textContent = count + ": " + list + " " + year + ".";
      var max = Math.max.apply(null, weeks.map(function (w) { return parseInt(w.capacity, 10) || 0; }));
      if (max > 0) {
        capacity.textContent = t(", do {n} {unit} sedmično", { n: max, unit: Utils.plural(max, "polaznik", "polaznika", "polaznika") });
        capacity.hidden = false;
      } else {
        capacity.hidden = true;
      }
    }).catch(function () {
      text.textContent = t("Sedmični termini tokom januara.");
      capacity.hidden = true;
    });
  }

  function load() {
    loadPrices();
    loadSchedule();
  }

  function onCreate(root) {
    $(root).on("click", "[data-action=retry]", loadPrices);
  }

  window.Pages = window.Pages || {};
  window.Pages.services = { onCreate: onCreate, onReady: load };
})();
