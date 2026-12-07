/* Admin panel: bookings, ski-school weeks, services, instructors and closed days. */
(function () {
  "use strict";
  var esc = Utils.esc;

  var cache = { services: {}, instructors: {}, weeks: {}, bookings: {} };
  var CATEGORY_LABELS = { private_instruction: "Privatni čas", ski_school: "Škola skijanja", other: "Ostalo" };
  var LEVEL_LABELS = { "početnik": "Početnik", napredni: "Napredni" };
  var MAX_PHOTO = 10 * 1024 * 1024;
  var DEFAULT_PHOTO = "/assets/img/team/default.svg";
  var showPastWeeks = false;

  function fail(err, fallback) { Api.report(err, fallback); }

  /* Table cell with its column name, shown as a label when tables become cards on phones. */
  function td(label, html, cls) {
    return '<td data-label="' + esc(label) + '"' + (cls ? ' class="' + cls + '"' : "") + ">" + html + "</td>";
  }

  function phoneLink(value) {
    return value ? '<a href="' + esc(Utils.telHref(value)) + '">' + esc(Utils.formatPhone(value)) + "</a>" : "–";
  }

  function isActiveWeek(w) { return String(w.is_active) === "1" || w.is_active === true; }

  function isPastWeek(w) { return String(w.end_date || "").slice(0, 10) < Utils.zoneNow().date; }

  function iconButton(action, id, icon, label, variant) {
    return '<button type="button" class="btn btn-sm ' + (variant || "btn-outline-secondary") + '" data-action="' + action +
      '" data-id="' + esc(id) + '" aria-label="' + esc(label) + '" title="' + esc(label) + '"><i class="bi ' + icon + '" aria-hidden="true"></i></button>';
  }

  function timeRange(start, hours) {
    var h = Utils.hourOf(start);
    var n = parseInt(hours, 10) || 0;
    return Utils.formatTime(start) + (isFinite(h) && n ? "–" + Utils.pad(h + n) + ":00" : "");
  }

  /* "Otkaži" button of a booking; the label names the booking for screen readers. */
  function cancelButton(id, label) {
    return '<button type="button" class="btn btn-sm btn-outline-danger btn-cancel" data-action="delete-booking" data-id="' + esc(id) +
      '" aria-label="' + esc("Otkaži: " + label) + '"><i class="bi bi-x-circle me-1" aria-hidden="true"></i>Otkaži</button>';
  }

  function dayLabel(iso) {
    var day = Utils.parseIsoDate(iso);
    return (day ? Utils.weekdayName(day, true) + " " : "") + Utils.formatDate(iso);
  }

  /*
   * Collapsible group (instructor or week). Phones get only the most relevant group open; a group the
   * admin opened or closed keeps that state when the list is drawn again (e.g. after a cancellation).
   */
  var openGroups = {};

  function isPhone() { return window.matchMedia("(max-width: 767px)").matches; }

  function group(key, open, title, extra, body) {
    if (Object.prototype.hasOwnProperty.call(openGroups, key)) open = openGroups[key];
    return '<details class="panel-group" data-group="' + esc(key) + '"' + (open ? " open" : "") + ">" +
      '<summary><h3 class="h6">' + title + "</h3>" + (extra || "") + "</summary>" + body + "</details>";
  }

  /* ---------- private bookings ---------- */

  var privateData = {};
  var privateFilter = "all";

  function lessonKey(b) { return String(b.date).slice(0, 10) + " " + Utils.formatTime(b.start_time); }

  function lessonText(b, instructor) {
    return (b.client_name || "Klijent") + ", " + dayLabel(b.date) + " " + timeRange(b.start_time, b.num_of_hours) +
      (instructor ? " (" + instructor + ")" : "");
  }

  function renderPrivate() {
    var box = document.getElementById("private-bookings");
    var todayIso = Utils.zoneNow().date;
    var tomorrowIso = Utils.isoDate(Utils.addDays(Utils.today(), 1));
    var match = {
      all: function () { return true; },
      today: function (b) { return String(b.date).slice(0, 10) === todayIso; },
      tomorrow: function (b) { return String(b.date).slice(0, 10) === tomorrowIso; }
    };
    var counts = { all: 0, today: 0, tomorrow: 0 };
    var groups = Object.keys(privateData).map(function (name) {
      var list = privateData[name].slice().sort(function (a, b) { return lessonKey(a).localeCompare(lessonKey(b)); });
      list.forEach(function (b) { Object.keys(counts).forEach(function (k) { if (match[k](b)) counts[k]++; }); });
      return { name: name, list: list.filter(match[privateFilter]) };
    }).filter(function (g) { return g.list.length; });
    Object.keys(counts).forEach(function (k) {
      var el = document.querySelector('#pane-private [data-count="' + k + '"]');
      if (el) el.textContent = counts[k];
    });
    if (!groups.length) {
      box.innerHTML = UI.empty(privateFilter === "today" ? "Danas nema privatnih časova."
        : privateFilter === "tomorrow" ? "Sutra nema privatnih časova." : "Nema nadolazećih privatnih časova.");
      return;
    }
    // On phones only the instructor with the next lesson starts open (all of them for Danas/Sutra).
    var first = groups.slice().sort(function (a, b) { return lessonKey(a.list[0]).localeCompare(lessonKey(b.list[0])); })[0];
    var withType = groups.some(function (g) { return g.list.some(function (b) { return !!b.service_name; }); });
    box.innerHTML = groups.map(function (g) {
      var rows = g.list.map(function (b) {
        cache.bookings[b.booking_id] = { text: lessonText(b, g.name), school: false };
        return "<tr>" + td("Datum", esc(dayLabel(b.date)), "text-nowrap") +
          td("Vrijeme", esc(timeRange(b.start_time, b.num_of_hours)), "text-nowrap") +
          td("Klijent", esc(b.client_name), "cell-wrap") + td("Telefon", phoneLink(b.client_phone), "text-nowrap") +
          (withType ? td("Vrsta", esc(b.service_name || Utils.sessionTypeLabel(b.session_type))) : "") +
          td("", cancelButton(b.booking_id, lessonText(b)), "text-end cell-actions") + "</tr>";
      }).join("");
      var next = g.list[0];
      var extra = '<span class="count">' + g.list.length + "</span>" +
        '<span class="group-note">' + esc(dayLabel(next.date) + " " + Utils.formatTime(next.start_time)) + "</span>";
      var open = !isPhone() || privateFilter !== "all" || g === first;
      return group("private:" + g.name, open, esc(g.name), extra,
        '<div class="table-responsive"><table class="table align-middle table-stack table-lessons">' +
        '<colgroup><col class="c-date"><col class="c-time"><col><col class="c-phone">' + (withType ? '<col class="c-type">' : "") + '<col class="c-action"></colgroup>' +
        '<thead><tr><th scope="col">Datum</th><th scope="col">Vrijeme</th><th scope="col">Klijent</th><th scope="col">Telefon</th>' +
        (withType ? '<th scope="col">Vrsta</th>' : "") + '<th scope="col"><span class="visually-hidden">Akcije</span></th></tr></thead>' +
        "<tbody>" + rows + "</tbody></table></div>");
    }).join("");
  }

  function loadPrivate() {
    var box = document.getElementById("private-bookings");
    box.innerHTML = UI.loading();
    return Api.get("admin/bookings/private").then(function (data) {
      privateData = {};
      (data && typeof data === "object" ? Object.keys(data) : []).forEach(function (name) {
        if (Array.isArray(data[name]) && data[name].length) privateData[name] = data[name];
      });
      renderPrivate();
    }).catch(function (err) {
      box.innerHTML = UI.errorState(err.message || "Rezervacije nisu učitane.");
    });
  }

  /* ---------- ski school ---------- */

  function weekRow(w) {
    var active = isActiveWeek(w);
    var left = w.spots_left === undefined || w.spots_left === null ? "–" : w.spots_left;
    return "<tr" + (isPastWeek(w) ? ' class="week-past"' : "") + ">" + td("Naziv", esc(w.label)) +
      td("Termin", esc(Utils.formatRange(w.start_date, w.end_date)), "text-nowrap") +
      td("Mjesta", esc(w.capacity)) + td("Slobodno", esc(left)) +
      td("Status", '<span class="status ' + (active ? "status-confirmed" : "status-cancelled") + '">' + (active ? "Otvorena" : "Zatvorena") + "</span>") +
      td("", iconButton("edit-week", w.id, "bi-pencil", "Uredi sedmicu") + " " +
        iconButton("delete-week", w.id, "bi-trash", "Obriši sedmicu", "btn-outline-danger"), "text-end text-nowrap cell-actions") + "</tr>";
  }

  /* Weeks that have ended are folded away behind a toggle, newest season first otherwise. */
  function renderWeeks() {
    var body = document.getElementById("weeks-body");
    var toggle = document.getElementById("toggle-past-weeks");
    var weeks = Object.keys(cache.weeks).map(function (k) { return cache.weeks[k]; })
      .sort(function (a, b) { return String(a.start_date).localeCompare(String(b.start_date)); });
    var past = weeks.filter(isPastWeek);
    var shown = showPastWeeks ? weeks : weeks.filter(function (w) { return !isPastWeek(w); });
    toggle.hidden = !past.length;
    toggle.textContent = showPastWeeks ? "Sakrij prošle sedmice" : "Prikaži prošle sedmice (" + past.length + ")";
    toggle.setAttribute("aria-expanded", showPastWeeks ? "true" : "false");
    body.innerHTML = shown.length ? shown.map(weekRow).join("")
      : '<tr><td colspan="6">' + UI.empty(past.length ? "Nema nadolazećih sedmica. Dodajte sedmice za sljedeću sezonu." : "Nema sedmica. Dodajte prvu sedmicu škole skijanja.") + "</td></tr>";
  }

  function loadWeeks() {
    var body = document.getElementById("weeks-body");
    body.innerHTML = '<tr><td colspan="6">' + UI.loading() + "</td></tr>";
    return Api.get("admin/ski-school/weeks").then(function (weeks) {
      weeks = Array.isArray(weeks) ? weeks : [];
      cache.weeks = {};
      weeks.forEach(function (w) { cache.weeks[w.id] = w; });
      renderWeeks();
    }).catch(function (err) {
      body.innerHTML = '<tr><td colspan="6">' + UI.errorState(err.message || "Sedmice nisu učitane.") + "</td></tr>";
    });
  }

  function loadSchoolBookings() {
    var box = document.getElementById("school-bookings");
    box.innerHTML = UI.loading();
    return Api.get("admin/bookings/ski-school").then(function (groups) {
      groups = Array.isArray(groups) ? groups : [];
      // Past weeks are listed only when they had sign-ups.
      groups = groups.filter(function (g) {
        var w = g.week || {};
        return !(w.end_date && isPastWeek(w)) || (Array.isArray(g.bookings) && g.bookings.length);
      }).sort(function (a, b) {
        return String((a.week || {}).start_date || "").localeCompare(String((b.week || {}).start_date || ""));
      });
      // The week that is on now or comes next starts open; on phones it is the only open one.
      var upcoming = groups.filter(function (g) { var w = g.week || {}; return !(w.end_date && isPastWeek(w)); })[0];
      var html = groups.map(function (g) {
        var w = g.week || {};
        var bookings = Array.isArray(g.bookings) ? g.bookings : [];
        var weekName = w.label || "Sedmica";
        var dates = w.start_date && w.end_date ? Utils.formatRange(w.start_date, w.end_date) : "";
        // Labels such as "Sedmica 1 (4.–8. januar)" already say the dates.
        var showDates = !!dates && !/\d\./.test(weekName);
        var title = esc(weekName) + (showDates ? ' <span class="group-dates">' + esc(dates) + "</span>" : "");
        var extra = '<span class="count">' + bookings.length + (w.capacity ? " / " + esc(w.capacity) : "") + "</span>";
        var past = !!(w.end_date && isPastWeek(w));
        var open = g === upcoming || (!isPhone() && !past);
        var key = "school:" + (w.id || weekName);
        if (!bookings.length) return group(key, open, title, extra, UI.empty("Nema prijava."));
        var rows = bookings.map(function (b) {
          var child = [b.child_first_name, b.child_last_name].filter(Boolean).join(" ");
          var text = (child || "Polaznik") + ", " + weekName;
          cache.bookings[b.booking_id] = { text: text + (showDates ? " (" + dates + ")" : ""), school: true };
          var notes = b.allergies
            ? '<span class="note-flag"><i class="bi bi-exclamation-triangle-fill" aria-hidden="true"></i> ' + esc(b.allergies) + "</span>" : "–";
          return "<tr>" + td("Polaznik", esc(child), "cell-wrap") +
            td("Nivo", esc(LEVEL_LABELS[b.ski_level] || b.ski_level)) +
            td("Napomene", notes, "cell-wrap") +
            td("Telefon", phoneLink(b.phone_number), "text-nowrap") +
            td("Rođen/a", esc(Utils.formatDate(b.date_of_birth)), "text-nowrap") +
            td("Prijavio/la", esc([b.user_name, b.user_surname].filter(Boolean).join(" ")), "cell-wrap") +
            td("Adresa", esc(b.address || "–"), "cell-wrap") + td("Veg.", String(b.is_vegetarian) === "1" ? "Da" : "Ne") +
            td("", cancelButton(b.booking_id, text), "text-end cell-actions") + "</tr>";
        }).join("");
        return group(key, open, title, extra,
          '<div class="table-responsive"><table class="table table-sm align-middle table-stack-lg table-signups">' +
          '<colgroup><col class="c-name"><col class="c-level"><col class="c-notes"><col class="c-phone"><col class="c-dob"><col class="c-parent"><col class="c-address"><col class="c-veg"><col class="c-action"></colgroup>' +
          '<thead><tr><th scope="col">Polaznik</th><th scope="col">Nivo</th><th scope="col">Napomene</th><th scope="col">Telefon</th><th scope="col">Rođen/a</th><th scope="col">Prijavio/la</th><th scope="col">Adresa</th><th scope="col">Veg.</th><th scope="col"><span class="visually-hidden">Akcije</span></th></tr></thead>' +
          "<tbody>" + rows + "</tbody></table></div>");
      }).join("");
      box.innerHTML = html || UI.empty("Nema prijava za školu skijanja.");
    }).catch(function (err) {
      box.innerHTML = UI.errorState(err.message || "Prijave nisu učitane.");
    });
  }

  function openWeek(week) {
    var form = document.getElementById("week-form");
    form.reset();
    $(form).validate().resetForm();
    $("#week-id").val(week ? week.id : "");
    $("#weekModalLabel").text(week ? "Uredi sedmicu" : "Nova sedmica");
    if (week) {
      $("#week-label").val(week.label);
      $("#week-start").val(String(week.start_date || "").slice(0, 10));
      $("#week-end").val(String(week.end_date || "").slice(0, 10));
      $("#week-capacity").val(week.capacity);
      $("#week-active").prop("checked", isActiveWeek(week));
    } else {
      $("#week-capacity").val(100);
    }
    UI.modal("weekModal").show();
  }

  /* ---------- services ---------- */

  /* 100000 -> "100.000 KM" */
  function formatKm(value) {
    var n = Number(value);
    if (!isFinite(n)) return value + " KM";
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " KM";
  }

  function loadServices() {
    var body = document.getElementById("services-body");
    body.innerHTML = '<tr><td colspan="5">' + UI.loading() + "</td></tr>";
    return Api.get("api/services", { auth: false }).then(function (services) {
      services = Array.isArray(services) ? services : [];
      cache.services = {};
      services.forEach(function (s) { cache.services[s.id] = s; });
      body.innerHTML = services.length ? services.map(function (s) {
        var price = s.price === null || s.price === undefined || s.price === "" ? "Na upit" : formatKm(s.price);
        var category = CATEGORY_LABELS[s.category] || s.category || "";
        if (s.category === "ski_school" && s.ski_level) category += " · " + (LEVEL_LABELS[s.ski_level] || s.ski_level);
        return "<tr>" + td("Usluga", esc(s.name), "cell-wrap") + td("Vrsta", esc(category), "text-nowrap") +
          td("Opis", esc(s.description || ""), "text-muted cell-wrap") + td("Cijena", esc(price), "text-nowrap") +
          td("", iconButton("edit-service", s.id, "bi-pencil", "Uredi uslugu") + " " +
            iconButton("delete-service", s.id, "bi-trash", "Obriši uslugu", "btn-outline-danger"), "text-end text-nowrap cell-actions") + "</tr>";
      }).join("") : '<tr><td colspan="5">' + UI.empty("Nema usluga.") + "</td></tr>";
    }).catch(function (err) {
      body.innerHTML = '<tr><td colspan="5">' + UI.errorState(err.message || "Usluge nisu učitane.") + "</td></tr>";
    });
  }

  function openService(service) {
    var form = document.getElementById("service-form");
    form.reset();
    $(form).validate().resetForm();
    $("#service-id").val(service ? service.id : "");
    $("#serviceModalLabel").text(service ? "Uredi uslugu" : "Nova usluga");
    if (service) {
      $("#service-name").val(service.name);
      $("#service-category").val(service.category || "private_instruction");
      $("#service-level").val(service.ski_level || "");
      $("#service-description").val(service.description || "");
      $("#service-price").val(service.price === null || service.price === undefined ? "" : service.price);
    }
    syncLevelField();
    UI.modal("serviceModal").show();
  }

  /* The level only applies to ski-school prices (the API picks the price from the child's level). */
  function syncLevelField() {
    var school = $("#service-category").val() === "ski_school";
    $("#service-level-field").prop("hidden", !school);
    $("#service-level").prop("disabled", !school);
  }

  /* ---------- instructors ---------- */

  function loadInstructors() {
    var body = document.getElementById("team-body");
    body.innerHTML = '<tr><td colspan="5">' + UI.loading() + "</td></tr>";
    return Api.get("admin/instructors").then(function (list) {
      list = Array.isArray(list) ? list : [];
      cache.instructors = {};
      list.forEach(function (i) { cache.instructors[i.id] = i; });
      body.innerHTML = list.length ? list.map(function (i) {
        var photo = Utils.safeUrl(i.image_url, DEFAULT_PHOTO);
        return "<tr>" + td("", '<img src="' + esc(photo) + '" alt="" class="avatar" width="40" height="40" loading="lazy">', "cell-avatar") +
          td("Ime", esc([i.name, i.surname].filter(Boolean).join(" "))) + td("Licenca", esc(i.licence || "–")) +
          td("Email", esc(i.username || ""), "cell-wrap") +
          td("", iconButton("edit-instructor", i.id, "bi-pencil", "Uredi instruktora") + " " +
            iconButton("delete-instructor", i.id, "bi-trash", "Obriši instruktora", "btn-outline-danger"), "text-end text-nowrap cell-actions") + "</tr>";
      }).join("") : '<tr><td colspan="5">' + UI.empty("Nema instruktora.") + "</td></tr>";
    }).catch(function (err) {
      body.innerHTML = '<tr><td colspan="5">' + UI.errorState(err.message || "Instruktori nisu učitani.") + "</td></tr>";
    });
  }

  var currentPhoto = DEFAULT_PHOTO;
  var previewUrl = null;

  function showPhotoPreview(file) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = file && ["image/jpeg", "image/png", "image/webp"].indexOf(file.type) !== -1 ? URL.createObjectURL(file) : null;
    document.getElementById("instructor-image-preview").src = previewUrl || currentPhoto;
  }

  function openInstructor(instructor) {
    var form = document.getElementById("instructor-form");
    form.reset();
    $(form).validate().resetForm();
    $(form).find(".is-invalid").removeClass("is-invalid");
    $("#instructor-id").val(instructor ? instructor.id : "");
    $("#instructorModalLabel").text(instructor ? "Uredi instruktora" : "Novi instruktor");
    $(form).find("[data-create-only]").prop("hidden", !!instructor).find("input").prop("disabled", !!instructor);
    // Current photo when editing; a newly chosen file replaces it in the preview.
    currentPhoto = instructor ? Utils.safeUrl(instructor.image_url, DEFAULT_PHOTO) : DEFAULT_PHOTO;
    showPhotoPreview(null);
    $("#instructor-image-name").attr("data-empty", instructor ? "Trenutna fotografija" : "Nije izabrana");
    window.updateFilePick(document.getElementById("instructor-image"));
    if (instructor) {
      $("#instructor-name").val(instructor.name);
      $("#instructor-surname").val(instructor.surname);
      $("#instructor-licence").val(instructor.licence || "");
      if (instructor.licence && !$("#instructor-licence").val()) {
        // Keep an unexpected stored value selectable instead of silently losing it.
        $("#instructor-licence").append($("<option>").val(instructor.licence).text(instructor.licence)).val(instructor.licence);
      }
    }
    UI.modal("instructorModal").show();
  }

  /* ---------- closed days ---------- */

  function loadBlocked() {
    var list = document.getElementById("blocked-list");
    list.innerHTML = "<li>" + UI.loading() + "</li>";
    return Api.get("admin/blocked-dates").then(function (dates) {
      dates = Array.isArray(dates) ? dates : [];
      var todayIso = Utils.zoneNow().date;
      dates = dates.filter(function (d) { return String(d.date).slice(0, 10) >= todayIso; })
        .sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
      // Consecutive days closed for the same reason are one row (a closure of the resort for a week).
      var runs = [];
      dates.forEach(function (d) {
        var iso = String(d.date).slice(0, 10);
        var last = runs[runs.length - 1];
        var prev = last && last.days[last.days.length - 1];
        if (last && (last.reason || "") === (d.reason || "") && Utils.isoDate(Utils.addDays(Utils.parseIsoDate(prev), 1)) === iso) {
          last.days.push(iso);
        } else {
          runs.push({ reason: d.reason || "", days: [iso] });
        }
      });
      function reopenButton(iso) {
        return '<button type="button" class="btn btn-sm btn-outline-secondary text-nowrap" data-action="unblock" data-id="' + esc(iso) +
          '" aria-label="' + esc("Ponovo otvori " + dayLabel(iso)) + '">Ponovo otvori</button>';
      }
      function reason(r) { return r ? ' <span class="text-muted">' + esc(r) + "</span>" : ""; }
      list.innerHTML = runs.length ? runs.map(function (run) {
        var first = run.days[0], last = run.days[run.days.length - 1];
        if (run.days.length === 1) {
          return "<li><span><strong>" + esc(dayLabel(first)) + "</strong>" + reason(run.reason) + "</span>" + reopenButton(first) + "</li>";
        }
        var days = run.days.map(function (iso) { return "<li><span>" + esc(dayLabel(iso)) + "</span>" + reopenButton(iso) + "</li>"; }).join("");
        var from = first.slice(0, 4) === last.slice(0, 4) ? dayLabel(first).replace(/\d{4}\.$/, "") : dayLabel(first);
        return '<li class="blocked-run"><details><summary><strong>' + esc(from + " – " + dayLabel(last)) + "</strong>" +
          ' <span class="count">' + run.days.length + " " + Utils.plural(run.days.length, "dan", "dana", "dana") + "</span>" + reason(run.reason) +
          '</summary><ul class="blocked-list">' + days + "</ul></details></li>";
      }).join("") : "<li>" + UI.empty("Nema blokiranih dana.") + "</li>";
    }).catch(function (err) {
      list.innerHTML = "<li>" + UI.errorState(err.message || "Blokirani dani nisu učitani.") + "</li>";
    });
  }

  /* "Otkazana 1 rezervacija. Blokiran je 09.12.2026." */
  function rangeResultText(cancelled, start, end) {
    var n = parseInt(cancelled, 10);
    var first;
    if (!isFinite(n) || n < 0) first = "Rezervacije u tom periodu su otkazane.";
    else if (n === 0) first = "Nije bilo rezervacija za otkazivanje.";
    else first = Utils.plural(n, "Otkazana", "Otkazane", "Otkazano") + " " + n + " " + Utils.plural(n, "rezervacija", "rezervacije", "rezervacija") + ".";
    var second = start === end
      ? "Blokiran je " + Utils.formatDate(start)
      : "Blokirani su dani od " + Utils.formatDate(start) + " do " + Utils.formatDate(end);
    return first + " " + second;
  }

  /* ---------- events (bound once) ---------- */

  function onCreate(root) {
    UI.initPasswordToggles(root);
    var $root = $(root);

    $root.on("click", "[data-action=add-service]", function () { openService(null); });
    $root.on("click", "[data-action=edit-service]", function () { openService(cache.services[this.getAttribute("data-id")]); });
    $root.on("click", "[data-action=delete-service]", function () {
      var s = cache.services[this.getAttribute("data-id")];
      if (!s) return;
      UI.confirm("Obrisati uslugu \"" + s.name + "\"?", { confirmText: "Obriši" }).then(function (ok) {
        if (!ok) return;
        Api.del("api/services/" + encodeURIComponent(s.id)).then(function () {
          UI.toast.success("Usluga je obrisana.");
          loadServices();
        }).catch(function (err) { fail(err, "Uslugu nije moguće obrisati."); });
      });
    });

    var $serviceForm = $("#service-form");
    $serviceForm.validate({
      rules: { name: { required: true, maxlength: 255 }, price: { digits: true, min: 0, max: 100000 } },
      messages: {
        name: { required: "Unesite naziv usluge." },
        price: {
          digits: "Cijena se unosi u cijelim KM, bez decimala (npr. 60).",
          min: "Cijena ne može biti negativna.",
          max: "Cijena je prevelika."
        }
      }
    });
    $("#service-category").on("change", syncLevelField);
    $serviceForm.on("submit", function (e) {
      e.preventDefault();
      if (!$serviceForm.valid()) return;
      var id = $("#service-id").val();
      var priceVal = $("#service-price").val();
      var category = $("#service-category").val();
      var payload = {
        name: $("#service-name").val().trim(),
        category: category,
        description: $("#service-description").val().trim(),
        price: priceVal === "" ? null : parseInt(priceVal, 10),
        ski_level: category === "ski_school" ? ($("#service-level").val() || null) : null
      };
      var req = id ? Api.put("api/services/" + encodeURIComponent(id), payload) : Api.post("api/services", payload);
      UI.busy($serviceForm.find("[type=submit]"), req, "Spremanje…").then(function () {
        UI.modal("serviceModal").hide();
        UI.toast.success(id ? "Usluga je ažurirana." : "Usluga je dodana.");
        loadServices();
      }).catch(function (err) { fail(err, "Uslugu nije moguće sačuvati."); });
    });

    $root.on("click", "[data-action=add-instructor]", function () { openInstructor(null); });
    $root.on("click", "[data-action=edit-instructor]", function () { openInstructor(cache.instructors[this.getAttribute("data-id")]); });
    $root.on("click", "[data-action=delete-instructor]", function () {
      var i = cache.instructors[this.getAttribute("data-id")];
      if (!i) return;
      UI.confirm("Obrisati instruktora " + [i.name, i.surname].join(" ") + "? Ova radnja se ne može poništiti.", { confirmText: "Obriši" }).then(function (ok) {
        if (!ok) return;
        Api.del("instructors/" + encodeURIComponent(i.id)).then(function () {
          UI.toast.success("Instruktor je obrisan.");
          loadInstructors();
        }).catch(function (err) { fail(err, "Instruktora nije moguće obrisati."); });
      });
    });

    $("#instructor-image").on("change", function () { showPhotoPreview(this.files[0] || null); });

    var $instructorForm = $("#instructor-form");
    $instructorForm.validate({
      rules: {
        name: { required: true, maxlength: 100 },
        surname: { required: true, maxlength: 100 },
        licence: { required: true },
        username: { required: true, strictEmail: true },
        password: { required: true, minlength: 8, maxBytes: 72 }
      },
      messages: {
        name: { required: "Unesite ime." },
        surname: { required: "Unesite prezime." },
        licence: "Izaberite licencu.",
        username: { required: "Unesite email za prijavu." },
        password: { required: "Unesite početnu lozinku.", minlength: "Lozinka mora imati najmanje 8 znakova." }
      }
    });
    $instructorForm.on("submit", function (e) {
      e.preventDefault();
      if (!$instructorForm.valid()) return;
      var id = $("#instructor-id").val();
      var file = document.getElementById("instructor-image").files[0];
      if (file && (["image/jpeg", "image/png", "image/webp"].indexOf(file.type) === -1 || file.size > MAX_PHOTO)) {
        UI.toast.error("Fotografija mora biti JPG, PNG ili WebP do 10 MB.");
        return;
      }
      var req;
      if (id) {
        req = Api.put("instructors/" + encodeURIComponent(id), {
          name: $("#instructor-name").val().trim(),
          surname: $("#instructor-surname").val().trim(),
          licence: $("#instructor-licence").val()
        }).then(function () {
          if (!file) return null;
          var fd = new FormData();
          fd.append("image", file);
          return Api.upload("instructors/" + encodeURIComponent(id) + "/image", fd);
        });
      } else {
        var fd = new FormData();
        fd.append("name", $("#instructor-name").val().trim());
        fd.append("surname", $("#instructor-surname").val().trim());
        fd.append("licence", $("#instructor-licence").val());
        fd.append("username", $("#instructor-email").val().trim().toLowerCase());
        fd.append("password", $("#instructor-password").val());
        if (file) fd.append("image", file);
        req = Api.upload("instructors", fd);
      }
      UI.busy($instructorForm.find("[type=submit]"), req, "Spremanje…").then(function () {
        UI.modal("instructorModal").hide();
        UI.toast.success(id ? "Instruktor je ažuriran." : "Instruktor je dodan.");
        loadInstructors();
      }).catch(function (err) {
        fail(err, "Instruktora nije moguće sačuvati.");
        if (id) loadInstructors();
      });
    });

    $root.on("click", "[data-action=add-week]", function () { openWeek(null); });
    $root.on("click", "[data-action=edit-week]", function () { openWeek(cache.weeks[this.getAttribute("data-id")]); });
    $root.on("click", "[data-action=delete-week]", function () {
      var w = cache.weeks[this.getAttribute("data-id")];
      if (!w) return;
      UI.confirm("Obrisati sedmicu \"" + w.label + "\" (" + Utils.formatRange(w.start_date, w.end_date) + ")?", { confirmText: "Obriši" }).then(function (ok) {
        if (!ok) return;
        Api.del("admin/ski-school/weeks/" + encodeURIComponent(w.id)).then(function () {
          UI.toast.success("Sedmica je obrisana.");
          loadWeeks();
          loadSchoolBookings();
        }).catch(function (err) {
          if (err.status !== 409 || err.code !== "week_has_bookings") {
            fail(err, "Sedmicu nije moguće obrisati.");
            return;
          }
          // Weeks with bookings cannot be deleted; offer to close them for new sign-ups instead.
          UI.confirm("Sedmica \"" + w.label + "\" ima prijave pa se ne može obrisati. Zatvoriti je za nove prijave?",
            { confirmText: "Zatvori sedmicu", danger: false }).then(function (close) {
            if (!close) return;
            Api.put("admin/ski-school/weeks/" + encodeURIComponent(w.id), { is_active: 0 }).then(function () {
              UI.toast.success("Sedmica je zatvorena za nove prijave.");
              loadWeeks();
              loadSchoolBookings();
            }).catch(function (e2) { fail(e2, "Sedmicu nije moguće zatvoriti."); });
          });
        });
      });
    });

    $.validator.addMethod("notBefore", function (value, el, otherSel) {
      var other = $(otherSel).val();
      return this.optional(el) || !other || value >= other;
    }, "Krajnji datum ne može biti prije početnog.");

    var $weekForm = $("#week-form");
    $weekForm.validate({
      rules: {
        label: { required: true, maxlength: 100 },
        start_date: { required: true },
        end_date: { required: true, notBefore: "#week-start" },
        capacity: { required: true, digits: true, min: 1, max: 1000 }
      },
      messages: {
        label: { required: "Unesite naziv sedmice." },
        start_date: "Izaberite početni datum.",
        end_date: { required: "Izaberite krajnji datum." },
        capacity: { required: "Unesite broj mjesta.", digits: "Unesite cijeli broj." }
      }
    });
    $weekForm.on("submit", function (e) {
      e.preventDefault();
      if (!$weekForm.valid()) return;
      var id = $("#week-id").val();
      var payload = {
        label: $("#week-label").val().trim(),
        start_date: $("#week-start").val(),
        end_date: $("#week-end").val(),
        capacity: parseInt($("#week-capacity").val(), 10),
        is_active: $("#week-active").is(":checked") ? 1 : 0
      };
      var req = id ? Api.put("admin/ski-school/weeks/" + encodeURIComponent(id), payload) : Api.post("admin/ski-school/weeks", payload);
      UI.busy($weekForm.find("[type=submit]"), req, "Spremanje…").then(function () {
        UI.modal("weekModal").hide();
        UI.toast.success(id ? "Sedmica je ažurirana." : "Sedmica je dodana.");
        loadWeeks();
        loadSchoolBookings();
      }).catch(function (err) { fail(err, "Sedmicu nije moguće sačuvati."); });
    });

    $root.on("click", "[data-action=delete-booking]", function () {
      var id = this.getAttribute("data-id");
      var b = cache.bookings[id];
      var msg = b ? (b.school ? "Otkazati prijavu: " : "Otkazati čas: ") + b.text + "?" : "Otkazati ovu rezervaciju?";
      UI.confirm(msg + " Klijent će dobiti email o otkazivanju.",
        { title: "Otkazivanje", confirmText: b && b.school ? "Otkaži prijavu" : "Otkaži čas" }).then(function (ok) {
        if (!ok) return;
        Api.del("bookings/" + encodeURIComponent(id)).then(function () {
          UI.toast.success("Rezervacija je otkazana.");
          loadPrivate();
          loadSchoolBookings();
          loadWeeks();
        }).catch(function (err) { fail(err, "Rezervaciju nije moguće otkazati."); });
      });
    });

    var $rangeForm = $("#range-form");
    $rangeForm.validate({
      rules: { start: { required: true }, end: { required: true, notBefore: "#range-start" } },
      messages: { start: "Izaberite početni datum.", end: { required: "Izaberite krajnji datum." } }
    });
    $rangeForm.on("submit", function (e) {
      e.preventDefault();
      if (!$rangeForm.valid()) return;
      var start = $("#range-start").val();
      var end = $("#range-end").val();
      var msg = "Otkazati sve rezervacije od " + Utils.formatDate(start) + " do " + Utils.formatDate(end) +
        " i blokirati te dane? Polaznici će dobiti email o otkazivanju.";
      UI.confirm(msg, { confirmText: "Otkaži i blokiraj", title: "Zatvaranje skijališta" }).then(function (ok) {
        if (!ok) return;
        UI.busy($rangeForm.find("[type=submit]"), Api.del("admin/bookings/range", { start_date: start, end_date: end }), "Otkazivanje…")
          .then(function (res) {
            UI.toast.success(rangeResultText(res && res.cancelled, start, end));
            $rangeForm[0].reset();
            loadBlocked();
            loadPrivate();
            loadSchoolBookings();
          }).catch(function (err) { fail(err, "Otkazivanje nije uspjelo."); });
      });
    });

    $root.on("click", "[data-action=unblock]", function () {
      var date = this.getAttribute("data-id");
      UI.confirm("Ponovo otvoriti " + dayLabel(date) + " za rezervacije?", { confirmText: "Ponovo otvori", danger: false }).then(function (ok) {
        if (!ok) return;
        Api.del("admin/blocked-dates/" + encodeURIComponent(date)).then(function () {
          UI.toast.success("Dan je ponovo otvoren.");
          loadBlocked();
        }).catch(function (err) { fail(err, "Dan nije moguće otvoriti."); });
      });
    });

    $root.on("change", "input[name=private-day]", function () {
      privateFilter = this.value;
      renderPrivate();
    });
    // Remember groups the admin opened or closed (a click on the summary, also by keyboard).
    $root.on("click", "details.panel-group > summary", function () {
      var details = this.parentNode;
      openGroups[details.getAttribute("data-group")] = !details.open;
    });

    $root.on("click", "#toggle-past-weeks", function () {
      showPastWeeks = !showPastWeeks;
      renderWeeks();
    });

    $root.on("click", "[data-action=retry]", onReady);
  }

  function onReady() {
    loadPrivate();
    loadWeeks();
    loadSchoolBookings();
    loadServices();
    loadInstructors();
    loadBlocked();
  }

  window.Pages = window.Pages || {};
  window.Pages.admin = { onCreate: onCreate, onReady: onReady };
})();
