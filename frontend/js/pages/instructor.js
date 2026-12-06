/* Instructor panel: own summary, upcoming lessons and day-by-day availability. */
(function () {
  "use strict";
  var esc = Utils.esc;

  var state = { existing: {}, bookedDates: {}, selected: {}, days: [] };
  var DAYS_AHEAD = 14;

  function buildDays() {
    // Today (Sarajevo time) and the next 13 days.
    var t = Utils.today();
    var days = [];
    for (var i = 0; i < DAYS_AHEAD; i++) days.push(Utils.addDays(t, i));
    return days;
  }

  function dayState(iso) {
    return { on: !!state.selected[iso], locked: !!state.bookedDates[iso] };
  }

  function tileInner(d) {
    var iso = Utils.isoDate(d);
    var st = dayState(iso);
    return '<span class="day-name">' + esc(Utils.weekdayName(d, true)) + "</span>" +
      '<span class="day-date">' + Utils.pad(d.getDate()) + "." + Utils.pad(d.getMonth() + 1) + ".</span>" +
      '<span class="day-state">' + (st.locked
        ? '<span class="booked-badge">Rezervisano</span>'
        : st.on ? '<i class="bi bi-check-lg" aria-hidden="true"></i>Dostupan' : "Nedostupan") + "</span>";
  }

  /* Sets classes, pressed state and text of one day button (the text says the state in words). */
  function paintTile(btn, d) {
    var st = dayState(Utils.isoDate(d));
    btn.className = "day-toggle" + (st.on ? " available" : "") + (st.locked ? " locked" : "");
    btn.setAttribute("aria-pressed", st.on ? "true" : "false");
    btn.innerHTML = tileInner(d);
  }

  function renderAvailability() {
    var grid = document.createElement("div");
    grid.className = "day-grid";
    state.days.forEach(function (d, i) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("data-date", Utils.isoDate(d));
      // In the 7-column grid the columns are Pon … Ned, so the first day starts under its weekday.
      if (i === 0) btn.style.setProperty("--weekday-col", String(((d.getDay() + 6) % 7) + 1));
      paintTile(btn, d);
      grid.appendChild(btn);
    });
    var box = document.getElementById("availability-weeks");
    box.innerHTML = "";
    box.appendChild(grid);
    updateSaveButton();
  }

  function changes() {
    var out = [];
    state.days.forEach(function (d) {
      var iso = Utils.isoDate(d);
      var wasOn = !!(state.existing[iso] && state.existing[iso].status === "active");
      var isOn = !!state.selected[iso];
      if (wasOn !== isOn) out.push({ date: iso, on: isOn, row: state.existing[iso] || null });
    });
    return out;
  }

  var saving = false;

  function saveButtons() {
    return [document.getElementById("save-availability"), document.getElementById("save-availability-bar")];
  }

  function updateSaveButton() {
    if (saving) return; // stays disabled until the saved state has been reloaded
    var n = changes().length;
    saveButtons().forEach(function (btn) {
      btn.disabled = n === 0;
      btn.textContent = n ? "Sačuvaj promjene (" + n + ")" : "Sačuvaj promjene";
    });
    document.getElementById("save-bar").hidden = n === 0;
  }

  /* Leaving the panel with unsaved changes asks first; "leave" drops the changes. */
  function canLeave() {
    if (saving || !state.days.length || !changes().length) return true;
    return UI.confirm("Niste sačuvali promjene dostupnosti (" + changes().length + "). Napustiti stranicu bez spremanja?",
      { title: "Nesačuvane promjene", confirmText: "Napusti bez spremanja" }).then(function (ok) {
      if (ok) discardChanges();
      return ok;
    });
  }

  function discardChanges() {
    state.selected = {};
    Object.keys(state.existing).forEach(function (iso) {
      if (state.existing[iso].status === "active") state.selected[iso] = true;
    });
    document.querySelectorAll("#availability-weeks .day-toggle").forEach(function (btn) {
      paintTile(btn, Utils.parseIsoDate(btn.getAttribute("data-date")));
    });
    updateSaveButton();
  }

  function cell(label, html) {
    return '<td data-label="' + esc(label) + '">' + html + "</td>";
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
      box.innerHTML = '<div class="table-responsive"><table class="table align-middle table-stack"><thead><tr>' +
        '<th scope="col">Datum</th><th scope="col">Vrijeme</th><th scope="col">Klijent</th><th scope="col">Telefon</th><th scope="col">Vrsta</th></tr></thead><tbody>' +
        list.map(function (b) {
          var h = Utils.hourOf(b.start_time), n = parseInt(b.num_of_hours, 10) || 0;
          var day = Utils.parseIsoDate(b.date);
          // The lesson type ("1 na 2") when the API sends it, otherwise the session type.
          var type = b.service_name || Utils.sessionTypeLabel(b.session_type);
          return "<tr>" + cell("Datum", esc((day ? Utils.weekdayName(day, true) + " " : "") + Utils.formatDate(b.date))) +
            cell("Vrijeme", esc(Utils.formatTime(b.start_time) + (isFinite(h) && n ? "–" + Utils.pad(h + n) + ":00" : ""))) +
            cell("Klijent", esc(b.client_name)) +
            cell("Telefon", b.phone ? '<a href="' + esc(Utils.telHref(b.phone)) + '">' + esc(Utils.formatPhone(b.phone)) + "</a>" : "–") +
            cell("Vrsta", esc(type)) + "</tr>";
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

  /* Reloads everything; the promise resolves when the availability grid shows the saved state. */
  function refresh() {
    state.days = buildDays();
    document.getElementById("availability-weeks").innerHTML = UI.loading();
    loadSummary();
    return Promise.all([loadAvailability(), loadBookings().catch(function () { /* table shows the error */ })])
      .then(renderAvailability)
      .catch(function (err) {
        document.getElementById("availability-weeks").innerHTML = UI.errorState(err.message || "Dostupnost nije učitana.");
      });
  }

  function save() {
    var list = changes();
    if (!list.length || saving) return;
    var requests = list.map(function (c) {
      if (c.on && !c.row) return Api.post("availability", { date: c.date, status: "active" });
      return Api.put("availability/" + encodeURIComponent(c.row.id), { date: c.date, status: c.on ? "active" : "not_active" });
    });
    saving = true;
    // The button stays busy until the panel has reloaded the saved state, so a second click
    // cannot send the same changes again.
    var done = Promise.allSettled(requests).then(function (results) {
      var failed = results.filter(function (r) { return r.status === "rejected"; });
      if (!failed.length) {
        UI.toast.success("Dostupnost je sačuvana.");
      } else {
        var first = failed[0].reason;
        if (!(first && first.handled)) {
          UI.toast.error("Nije sačuvano " + failed.length + " od " + results.length + " promjena. " + ((first && first.message) || ""));
        }
      }
      return refresh();
    });
    var bar = saveButtons()[1];
    UI.busy(bar, done, "Spremanje…");
    UI.busy(saveButtons()[0], done, "Spremanje…").then(function () {
      saving = false;
      updateSaveButton();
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
      paintTile(this, Utils.parseIsoDate(iso));
      updateSaveButton();
    });
    $("#save-availability, #save-availability-bar").on("click", save);
    $(root).on("click", "[data-action=retry]", refresh);
    // Closing the tab or reloading with unsaved changes: the browser's own question (no custom text possible).
    window.addEventListener("beforeunload", function (e) {
      if (Router.current() !== "instructor_panel" || saving || !Session.isLoggedIn() || !changes().length) return;
      e.preventDefault();
      e.returnValue = "";
    });
  }

  function onReady() {
    var user = Session.user() || {};
    document.getElementById("instructor-greeting").textContent = "Dobrodošli, " + [user.name, user.surname].filter(Boolean).join(" ");
    refresh();
  }

  window.Pages = window.Pages || {};
  window.Pages.instructor = { onCreate: onCreate, onReady: onReady, canLeave: canLeave };
})();
