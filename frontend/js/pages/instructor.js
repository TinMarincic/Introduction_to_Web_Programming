/* Instructor panel: own summary, upcoming lessons and day-by-day availability. */
(function () {
  "use strict";
  var esc = Utils.esc;

  var state = { existing: {}, bookedDates: {}, selected: {}, days: [] };

  function buildDays() {
    // This week from today, plus all of next week (Monday to Sunday).
    var t = Utils.today();
    var daysToSunday = (7 - t.getDay()) % 7;
    var thisWeek = [], nextWeek = [];
    for (var i = 0; i <= daysToSunday; i++) thisWeek.push(Utils.addDays(t, i));
    for (var j = 1; j <= 7; j++) nextWeek.push(Utils.addDays(t, daysToSunday + j));
    return [{ title: "Ova sedmica", days: thisWeek }, { title: "Sljedeća sedmica", days: nextWeek }];
  }

  function renderAvailability() {
    var html = state.days.map(function (week) {
      return '<div class="week-block"><h3 class="h6">' + esc(week.title) + '</h3><div class="day-grid">' +
        week.days.map(function (d) {
          var iso = Utils.isoDate(d);
          var on = !!state.selected[iso];
          var locked = !!state.bookedDates[iso];
          return '<button type="button" class="day-toggle' + (on ? " available" : "") + (locked ? " locked" : "") + '" data-date="' + iso + '"' +
            ' aria-pressed="' + (on ? "true" : "false") + '">' +
            '<span class="day-name">' + esc(Utils.weekdayName(d, true)) + "</span>" +
            '<span class="day-date">' + Utils.pad(d.getDate()) + "." + Utils.pad(d.getMonth() + 1) + ".</span>" +
            (locked ? '<i class="bi bi-lock-fill" aria-label="Ima rezervaciju"></i>' : "") +
            "</button>";
        }).join("") + "</div></div>";
    }).join("");
    document.getElementById("availability-weeks").innerHTML = html;
    updateSaveButton();
  }

  function changes() {
    var out = [];
    state.days.forEach(function (w) {
      w.days.forEach(function (d) {
        var iso = Utils.isoDate(d);
        var wasOn = !!(state.existing[iso] && state.existing[iso].status === "active");
        var isOn = !!state.selected[iso];
        if (wasOn !== isOn) out.push({ date: iso, on: isOn, row: state.existing[iso] || null });
      });
    });
    return out;
  }

  function updateSaveButton() {
    var n = changes().length;
    var btn = document.getElementById("save-availability");
    btn.disabled = n === 0;
    btn.textContent = n ? "Sačuvaj promjene (" + n + ")" : "Sačuvaj promjene";
  }

  function loadBookings() {
    var box = document.getElementById("instructor-bookings");
    box.innerHTML = UI.loading();
    return Api.get("me/instructor/bookings").then(function (list) {
      list = Array.isArray(list) ? list : [];
      state.bookedDates = {};
      list.forEach(function (b) { state.bookedDates[String(b.date).slice(0, 10)] = true; });
      if (!list.length) {
        box.innerHTML = UI.empty("Nemate nadolazećih časova.");
        return;
      }
      box.innerHTML = '<div class="table-responsive"><table class="table align-middle"><thead><tr>' +
        '<th scope="col">Datum</th><th scope="col">Vrijeme</th><th scope="col">Klijent</th><th scope="col">Telefon</th><th scope="col">Vrsta</th><th scope="col">Status</th></tr></thead><tbody>' +
        list.map(function (b) {
          var h = Utils.hourOf(b.start_time), n = parseInt(b.num_of_hours, 10) || 0;
          var day = Utils.parseIsoDate(b.date);
          return "<tr><td>" + esc((day ? Utils.weekdayName(day, true) + " " : "") + Utils.formatDate(b.date)) + "</td>" +
            "<td>" + esc(Utils.formatTime(b.start_time) + (isFinite(h) && n ? "–" + Utils.pad(h + n) + ":00" : "")) + "</td>" +
            "<td>" + esc(b.client_name) + "</td>" +
            "<td>" + (b.phone ? '<a href="tel:' + esc(String(b.phone).replace(/[^+\d]/g, "")) + '">' + esc(b.phone) + "</a>" : "–") + "</td>" +
            "<td>" + esc(Utils.sessionTypeLabel(b.session_type)) + "</td>" +
            '<td><span class="status status-' + esc(b.status) + '">' + esc(Utils.statusLabel(b.status)) + "</span></td></tr>";
        }).join("") + "</tbody></table></div>";
    }).catch(function (err) {
      box.innerHTML = UI.errorState(err.message || "Časovi nisu učitani.");
      throw err;
    });
  }

  function loadAvailability() {
    return Api.get("me/availability").then(function (rows) {
      state.existing = {};
      state.selected = {};
      (Array.isArray(rows) ? rows : []).forEach(function (r) {
        var iso = String(r.date).slice(0, 10);
        state.existing[iso] = r;
        if (r.status === "active") state.selected[iso] = true;
      });
    });
  }

  function loadSummary() {
    return Api.get("me/instructor/summary").then(function (s) {
      $("#stat-hours").text(s && s.hours_this_month !== undefined && s.hours_this_month !== null ? s.hours_this_month : 0);
      $("#stat-upcoming").text(s && s.upcoming_this_month !== undefined && s.upcoming_this_month !== null ? s.upcoming_this_month : 0);
    }).catch(function () {
      $("#stat-hours, #stat-upcoming").text("–");
    });
  }

  function refresh() {
    state.days = buildDays();
    document.getElementById("availability-weeks").innerHTML = UI.loading();
    loadSummary();
    Promise.all([loadAvailability(), loadBookings().catch(function () { /* table shows the error */ })])
      .then(renderAvailability)
      .catch(function (err) {
        document.getElementById("availability-weeks").innerHTML = UI.errorState(err.message || "Dostupnost nije učitana.");
      });
  }

  function save() {
    var list = changes();
    if (!list.length) return;
    var requests = list.map(function (c) {
      if (c.on && !c.row) return Api.post("availability", { date: c.date, status: "active" });
      return Api.put("availability/" + encodeURIComponent(c.row.id), { date: c.date, status: c.on ? "active" : "not_active" });
    });
    var btn = document.getElementById("save-availability");
    UI.busy(btn, Promise.allSettled(requests), "Spremanje…").then(function (results) {
      var failed = results.filter(function (r) { return r.status === "rejected"; });
      if (!failed.length) {
        UI.toast.success("Dostupnost je sačuvana.");
      } else {
        var first = failed[0].reason;
        if (!(first && first.handled)) {
          UI.toast.error("Nije sačuvano " + failed.length + " od " + results.length + " promjena. " + ((first && first.message) || ""));
        }
      }
      refresh();
    });
  }

  function onCreate(root) {
    $(root).on("click", ".day-toggle", function () {
      var iso = this.getAttribute("data-date");
      if (state.selected[iso] && state.bookedDates[iso]) {
        UI.toast.info("Na ovaj dan imate rezervaciju, pa dostupnost ostaje uključena.");
        return;
      }
      state.selected[iso] = !state.selected[iso];
      this.classList.toggle("available", !!state.selected[iso]);
      this.setAttribute("aria-pressed", state.selected[iso] ? "true" : "false");
      updateSaveButton();
    });
    $("#save-availability").on("click", save);
    $(root).on("click", "[data-action=retry]", refresh);
  }

  function onReady() {
    var user = Session.user() || {};
    document.getElementById("instructor-greeting").textContent = "Dobrodošli, " + [user.name, user.surname].filter(Boolean).join(" ");
    refresh();
  }

  window.Pages = window.Pages || {};
  window.Pages.instructor = { onCreate: onCreate, onReady: onReady };
})();
