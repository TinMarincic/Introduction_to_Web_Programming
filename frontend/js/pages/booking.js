/*
 * Booking: private lessons (date -> available instructor -> free start slot -> duration)
 * and ski-school weeks, plus the visitor's own bookings with cancellation.
 * The API re-checks availability, conflicts, capacity and permissions on every request.
 * All "today" and "now" decisions use Sarajevo time (Utils.zoneNow), like the API.
 */
(function () {
  "use strict";
  var esc = Utils.esc;
  var t = I18n.t;
  var C = window.AppConfig;

  var state = {
    services: [],      // private_instruction services offered in the select
    allServices: [],   // every service (ski-school prices for the summary)
    weeks: [],
    weeksLoaded: false, // false while loading or after a failed load
    myBookings: {},     // id -> booking, for the cancel dialog
    busy: [],          // [{start: hour, hours: n}] for the selected instructor/date
    instructors: {},   // id -> name for the selected date
    unavailableDays: {}, // "yyyy-mm-dd" -> true, from GET availability/days
    preferredInstructor: null, // from the team page ("Rezervišite termin" on a card)
    preferredService: null,
    seq: 0,            // ignores responses that arrive after the selection changed
    daysSeq: 0,
    datePicker: null
  };

  /* ---------- helpers ---------- */

  function isAdmin() { return Session.hasRole("admin"); }

  function lastBookableDay() {
    // Current week and next week (until Sunday of next week), in Sarajevo time.
    var t = Utils.today();
    var daysToSunday = (7 - t.getDay()) % 7;
    return Utils.addDays(t, daysToSunday + 7);
  }

  /* Today can no longer be booked once the last start hour has begun in Sarajevo. */
  function todayClosed() {
    return Utils.zoneNow().hour >= C.BOOKING_LAST_START_HOUR;
  }

  function firstBookableDay() {
    return todayClosed() ? Utils.addDays(Utils.today(), 1) : Utils.today();
  }

  function isDayDisabled(date) {
    var iso = Utils.isoDate(date);
    if (iso === Utils.zoneNow().date && todayClosed()) return true;
    return !!state.unavailableDays[iso];
  }

  function bookedHours() {
    var set = {};
    state.busy.forEach(function (b) {
      for (var h = b.start; h < b.start + b.hours; h++) set[h] = true;
    });
    return set;
  }

  function setOptions(select, placeholder, options, disabled) {
    var html = '<option value="">' + esc(placeholder) + "</option>";
    options.forEach(function (o) {
      html += '<option value="' + esc(o.value) + '"' + (o.disabled ? " disabled" : "") + (o.lang ? ' lang="' + o.lang + '"' : "") + ">" +
        esc(o.label) + "</option>";
    });
    select.innerHTML = html;
    select.disabled = !!disabled;
  }

  /* Cold-start note under a field while its options load. */
  function slowUnder(id, promise) {
    var el = document.getElementById(id);
    return UI.whenSlow(promise, function (note) { el.parentNode.insertBefore(note, el.nextSibling); });
  }

  function serviceById(id) {
    for (var i = 0; i < state.allServices.length; i++) {
      if (String(state.allServices[i].id) === String(id)) return state.allServices[i];
    }
    return null;
  }

  function priceOf(service) {
    if (!service || service.price === null || service.price === undefined || service.price === "") return null;
    var n = Number(service.price);
    return isFinite(n) ? n : null;
  }

  /* Messages under the start times and under the week select (missing choice, or a conflict from the API). */
  function showFieldNote(id, text, scrollTo) {
    var el = document.getElementById(id);
    el.textContent = text;
    el.hidden = false;
    if (scrollTo) {
      var target = document.getElementById(scrollTo);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  function hideFieldNote(id) {
    document.getElementById(id).hidden = true;
  }

  /* "2027-01-04", "2027-01-08" -> "4.–8. jan." (fits a closed select on a 320 px phone) */
  var MONTHS_SHORT = ["jan.", "feb.", "mar.", "apr.", "maj", "jun", "jul", "avg.", "sep.", "okt.", "nov.", "dec."];
  var MONTHS_SHORT_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function shortRange(start, end) {
    var a = Utils.parseIsoDate(start), b = Utils.parseIsoDate(end);
    if (!a || !b) return Utils.formatRange(start, end);
    if (I18n.lang === "en") {
      // "4–8 Jan", "29 Jan – 2 Feb"
      if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) return a.getDate() + "–" + b.getDate() + " " + MONTHS_SHORT_EN[b.getMonth()];
      return a.getDate() + " " + MONTHS_SHORT_EN[a.getMonth()] + " – " + b.getDate() + " " + MONTHS_SHORT_EN[b.getMonth()];
    }
    if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) {
      return a.getDate() + ".–" + b.getDate() + ". " + MONTHS_SHORT[b.getMonth()];
    }
    return a.getDate() + ". " + MONTHS_SHORT[a.getMonth()] + " – " + b.getDate() + ". " + MONTHS_SHORT[b.getMonth()];
  }

  function weekSpotsLabel(left) {
    return left > 0 ? left + " " + Utils.plural(left, "mjesto", "mjesta", "mjesta") : t("popunjeno");
  }

  function hasOpenWeek() {
    return state.weeks.some(function (w) { return parseInt(w.spots_left, 10) > 0; });
  }

  var levelLabel = I18n.levelLabel;

  /* "bs" for admin-entered text an English page shows untranslated (its element gets lang="bs"), else null. */
  function langOf(text) {
    return text && !I18n.contentInfo(text).translated ? "bs" : null;
  }

  /* "Pon 07.12.2026." (summary, booking cards and the date field use the same form) */
  function dayLabel(iso) {
    var day = Utils.parseIsoDate(iso);
    return (day ? Utils.weekdayName(day, true) + " " : "") + Utils.formatDate(iso);
  }

  /* ---------- available days in the calendar ---------- */

  function redrawCalendar() {
    if (!state.datePicker) return;
    state.datePicker.set("minDate", firstBookableDay());
    state.datePicker.set("maxDate", lastBookableDay());
    state.datePicker.redraw();
    var picked = state.datePicker.selectedDates[0];
    if (picked && isDayDisabled(picked)) {
      state.datePicker.clear();
      onDateChange("");
    }
  }

  /*
   * Days with no free instructor (closed ski area, days off, fully booked) are disabled.
   * If the API does not offer this yet (404) or fails, every day in the window stays selectable
   * and the instructor list explains a day without instructors.
   */
  function loadDays() {
    var seq = ++state.daysSeq;
    var from = Utils.isoDate(firstBookableDay());
    var to = Utils.isoDate(lastBookableDay());
    return Api.get("availability/days?from=" + from + "&to=" + to, { auth: false }).then(function (days) {
      if (seq !== state.daysSeq) return;
      state.unavailableDays = {};
      (Array.isArray(days) ? days : []).forEach(function (d) {
        if (d && typeof d.date === "string" && d.available === false) state.unavailableDays[d.date.slice(0, 10)] = true;
      });
      redrawCalendar();
    }).catch(function () {
      if (seq !== state.daysSeq) return;
      state.unavailableDays = {};
      redrawCalendar();
    });
  }

  /* ---------- private lesson: cascading fields ---------- */

  function resetInstructor(text) {
    setOptions(document.getElementById("booking-instructor-select"), text || t("Prvo izaberite datum"), [], true);
    var note = document.getElementById("instructor-note");
    note.hidden = true;
    note.textContent = "";
    state.instructors = {};
    resetSlots(t("Prvo izaberite instruktora"));
  }

  function resetSlots(text, loading) {
    state.busy = [];
    document.getElementById("booking-start").value = "";
    hideFieldNote("start-error");
    document.getElementById("start-slots").innerHTML = loading
      ? '<div class="slot-placeholder">' + UI.loading(text, true) + "</div>"
      : '<span class="slot-placeholder">' + esc(text) + "</span>";
    resetHours(t("Prvo izaberite početak"));
  }

  function resetHours(text) {
    setOptions(document.getElementById("booking-hours"), text, [], true);
    updateSummary();
  }

  function onDateChange(dateStr) {
    var seq = ++state.seq;
    if (!dateStr) { resetInstructor(); return Promise.resolve(); }
    resetInstructor(t("Učitavanje instruktora…"));
    var req = Api.get("instructors/available?date=" + encodeURIComponent(dateStr), { auth: false });
    slowUnder("booking-instructor-select", req);
    return req.then(function (list) {
      if (seq !== state.seq) return;
      var select = document.getElementById("booking-instructor-select");
      var options = (Array.isArray(list) ? list : []).map(function (i) {
        var name = [i.name, i.surname].filter(Boolean).join(" ");
        state.instructors[i.id] = name;
        return { value: i.id, label: name };
      });
      var note = document.getElementById("instructor-note");
      if (!options.length) {
        setOptions(select, t("Nema slobodnih instruktora"), [], true);
        note.textContent = t("Za ovaj datum nema slobodnih instruktora. Izaberite drugi datum.");
        note.hidden = false;
        return;
      }
      setOptions(select, t("Izaberite instruktora"), options, false);
      var preferred = state.preferredInstructor;
      if (preferred) {
        if (options.some(function (o) { return String(o.value) === String(preferred); })) {
          select.value = String(preferred);
          $(select).trigger("change");
        } else {
          note.textContent = t("Instruktor kojeg ste izabrali nije slobodan ovog dana. Izaberite drugog instruktora ili drugi datum.");
          note.hidden = false;
        }
      } else if (options.length === 1) {
        // Only one instructor is free that day: nothing to choose.
        select.value = String(options[0].value);
        $(select).trigger("change");
      }
    }).catch(function (err) {
      if (seq !== state.seq) return;
      resetInstructor(t("Instruktori nisu učitani"));
      Api.report(err, t("Nije moguće učitati instruktore."));
    });
  }

  function onInstructorChange() {
    var seq = ++state.seq;
    var instructorId = document.getElementById("booking-instructor-select").value;
    var date = document.getElementById("booking-date").value;
    var note = document.getElementById("instructor-note");
    if (instructorId && state.preferredInstructor && String(instructorId) === String(state.preferredInstructor)) {
      note.hidden = true;
    }
    if (!instructorId || !date) { resetSlots(t("Prvo izaberite instruktora")); return Promise.resolve(); }
    resetSlots(t("Učitavanje termina…"), true);
    return Api.get("instructors/" + encodeURIComponent(instructorId) + "/busy?date=" + encodeURIComponent(date), { auth: false })
      .then(function (busy) {
        if (seq !== state.seq) return;
        state.busy = (Array.isArray(busy) ? busy : []).map(function (b) {
          return { start: Utils.hourOf(b.start_time), hours: parseInt(b.num_of_hours, 10) || 0 };
        }).filter(function (b) { return isFinite(b.start) && b.hours > 0; });
        renderSlots(date);
      })
      .catch(function (err) {
        if (seq !== state.seq) return;
        resetSlots(t("Termini nisu učitani"));
        Api.report(err, t("Nije moguće učitati termine."));
      });
  }

  function renderSlots(date) {
    var booked = bookedHours();
    var now = Utils.zoneNow();
    var isToday = date === now.date;
    var html = "";
    var free = 0, past = 0;
    for (var h = C.BOOKING_FIRST_HOUR; h <= C.BOOKING_LAST_START_HOUR; h++) {
      var label = Utils.pad(h) + ":00";
      var isPast = isToday && h <= now.hour;
      var taken = !!booked[h];
      var disabled = isPast || taken;
      if (isPast) past++;
      // Roving tab stop: only the first free slot is in the tab order (arrow keys move between slots).
      html += '<button type="button" class="slot" role="radio" aria-checked="false" data-hour="' + h + '"' +
        (disabled ? " disabled" : ' tabindex="' + (free === 0 ? "0" : "-1") + '"') + ">" +
        '<span class="slot-time">' + label + "</span>" +
        (taken ? '<span class="slot-state">' + esc(t("zauzeto")) + "</span>" : isPast ? '<span class="slot-state">' + esc(t("prošlo")) + "</span>" : "") +
        "</button>";
      if (!disabled) free++;
    }
    var box = document.getElementById("start-slots");
    if (!free) {
      box.innerHTML = '<span class="slot-placeholder">' +
        esc(past ? t("Za danas više nema slobodnih termina. Izaberite drugi datum.") : t("Instruktor nema slobodnih termina ovog dana.")) + "</span>";
      return;
    }
    box.innerHTML = html;
  }

  function selectSlot(button) {
    var hour = parseInt(button.getAttribute("data-hour"), 10);
    document.querySelectorAll("#start-slots .slot").forEach(function (b) {
      var on = b === button;
      b.classList.toggle("selected", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      if (!b.disabled) b.setAttribute("tabindex", on ? "0" : "-1");
    });
    document.getElementById("booking-start").value = Utils.pad(hour) + ":00";
    hideFieldNote("start-error");

    var booked = bookedHours();
    var options = [];
    for (var d = 1; d <= C.BOOKING_MAX_HOURS; d++) {
      if (hour + d > C.BOOKING_CLOSING_HOUR) break;
      if (booked[hour + d - 1]) break;
      options.push({ value: d, label: t("{hours} (do {time})", { hours: Utils.hoursLabel(d), time: Utils.pad(hour + d) + ":00" }) });
    }
    var hoursSelect = document.getElementById("booking-hours");
    var previous = hoursSelect.value;
    setOptions(hoursSelect, t("Izaberite trajanje"), options, false);
    // Keep the chosen length if it still fits, otherwise start with the shortest one (1 sat).
    var keep = options.some(function (o) { return String(o.value) === previous; });
    if (options.length) hoursSelect.value = keep ? previous : String(options[0].value);
    $(hoursSelect).trigger("change");
    updateSummary();
  }

  /* ---------- summary before the confirm button ---------- */

  function currentType() {
    return $("input[name=sessionType]:checked").val() || null;
  }

  function summaryParts() {
    var type = currentType();
    if (type === "privateInstruction") {
      var instructorId = document.getElementById("booking-instructor-select").value;
      var date = document.getElementById("booking-date").value;
      var start = document.getElementById("booking-start").value;
      var hours = parseInt(document.getElementById("booking-hours").value, 10);
      var service = serviceById(document.getElementById("booking-service").value);
      if (!instructorId || !date || !start || !hours || !service) return null;
      var startH = Utils.hourOf(start);
      var price = priceOf(service);
      return [
        [t("Instruktor"), state.instructors[instructorId] || ""],
        [t("Datum"), dayLabel(date)],
        [t("Vrijeme"), start + "–" + Utils.pad(startH + hours) + ":00"],
        [t("Vrsta časa"), I18n.content(service.name), langOf(service.name)],
        [t("Cijena"), price === null ? t("na upit") : (price * hours) + " KM"]
      ];
    }
    if (type === "skiSchool") {
      var weekId = document.getElementById("school-week").value;
      var level = document.getElementById("school-level").value;
      var week = null;
      state.weeks.forEach(function (w) { if (String(w.id) === String(weekId)) week = w; });
      if (!week || !level) return null;
      var schoolPrice = priceOf(schoolServiceFor(level));
      return [
        [t("Program"), t("Škola skijanja")],
        [t("Sedmica"), Utils.formatWeek(week.start_date, week.end_date)],
        [t("Nivo"), levelLabel(level)],
        [t("Cijena"), schoolPrice === null ? t("na upit") : schoolPrice + " KM"]
      ];
    }
    return null;
  }

  function schoolServiceFor(level) {
    var school = state.allServices.filter(function (s) { return s.category === "ski_school"; });
    var exact = school.filter(function (s) { return s.ski_level === level; })[0];
    if (exact) return exact;
    var generic = school.filter(function (s) { return !s.ski_level; });
    return generic.length === 1 ? generic[0] : null;
  }

  function updateSummary() {
    var box = document.getElementById("booking-summary");
    if (!box) return;
    var rows = summaryParts();
    // Phone booking (admin): the summary starts with the client it is made for.
    if (rows && isAdmin() && currentType() === "privateInstruction") {
      var who = [$("#participant-first-name").val(), $("#participant-last-name").val()].map(function (v) { return String(v || "").trim(); })
        .filter(Boolean).join(" ");
      var phoneEl = document.getElementById("participant-phone");
      var iti = window.intlTelInputGlobals && window.intlTelInputGlobals.getInstance(phoneEl);
      var phone = phoneEl.value.trim() && iti && iti.isValidNumber() ? window.phoneForApi(phoneEl) : phoneEl.value.trim();
      if (who) rows.unshift([t("Klijent"), who + (phone ? " (" + phone + ")" : "")]);
    }
    box.hidden = !rows;
    // One item per line; the price (always last) stands out.
    box.innerHTML = rows ? rows.filter(function (r) { return r[1]; }).map(function (r) {
      return '<div' + (r[0] === t("Cijena") ? ' class="summary-price"' : "") + "><dt>" + esc(r[0]) + "</dt><dd" + (r[2] ? ' lang="' + r[2] + '"' : "") + ">" + esc(r[1]) + "</dd></div>";
    }).join("") : "";
  }

  /* ---------- ski school ---------- */

  function renderWeeks() {
    var select = document.getElementById("school-week");
    var previous = select.value;
    if (!state.weeks.length) {
      setOptions(select, t("Trenutno nema otvorenih termina"), [], true);
      return;
    }
    var options = state.weeks.map(function (w) {
      var left = parseInt(w.spots_left, 10);
      var label = shortRange(w.start_date, w.end_date) + " · " + weekSpotsLabel(isFinite(left) ? left : 0);
      return { value: w.id, label: label, disabled: !(left > 0) };
    });
    setOptions(select, t("Izaberite sedmicu"), options, false);
    if (previous && options.some(function (o) { return String(o.value) === previous && !o.disabled; })) select.value = previous;
  }

  function loadWeeks() {
    var select = document.getElementById("school-week");
    if (!state.weeks.length) setOptions(select, t("Učitavanje termina…"), [], true);
    var req = Api.get("ski-school/weeks", { auth: false });
    slowUnder("school-week", req);
    return req.then(function (weeks) {
      state.weeks = (Array.isArray(weeks) ? weeks : []).slice().sort(function (a, b) {
        return String(a.start_date).localeCompare(String(b.start_date));
      });
      state.weeksLoaded = true;
      renderWeeks();
      showType(currentType());
    }).catch(function (err) {
      state.weeks = [];
      state.weeksLoaded = false;
      setOptions(select, t("Termini nisu učitani"), [], true);
      Api.report(err, t("Nije moguće učitati termine škole skijanja."));
    });
  }

  function loadServices() {
    var select = document.getElementById("booking-service");
    setOptions(select, t("Učitavanje usluga…"), [], true);
    var req = Api.get("api/services", { auth: false });
    slowUnder("booking-service", req);
    return req.then(function (services) {
      state.allServices = Array.isArray(services) ? services : [];
      state.services = state.allServices.filter(function (s) { return s.category === "private_instruction"; });
      setOptions(select, state.services.length ? t("Izaberite vrstu časa") : t("Nema dostupnih usluga"),
        state.services.map(function (s) {
          var price = priceOf(s);
          return { value: s.id, label: I18n.content(s.name) + (price === null ? "" : " · " + t("{price} KM/sat", { price: price })), lang: langOf(s.name) };
        }), !state.services.length);
      if (state.preferredService && serviceById(state.preferredService)) select.value = String(state.preferredService);
      updateSummary();
    }).catch(function (err) {
      setOptions(select, t("Usluge nisu učitane"), [], true);
      Api.report(err, t("Nije moguće učitati usluge."));
    });
  }

  /* ---------- form switching and reset ---------- */

  function showType(type) {
    var priv = type === "privateInstruction";
    var school = type === "skiSchool";
    // Every week full, or none open: one line with a way to ask, in place of the form.
    var closed = school && state.weeksLoaded && !hasOpenWeek();
    var pf = document.getElementById("private-fields");
    var sf = document.getElementById("school-fields");
    pf.hidden = !priv; pf.disabled = !priv;
    sf.hidden = !school || closed; sf.disabled = !school || closed;
    document.getElementById("school-closed").hidden = !closed;
    document.getElementById("school-closed-text").textContent = state.weeks.length
      ? t("Sve sedmice škole skijanja su popunjene.")
      : t("Trenutno nema otvorenih termina škole skijanja.");
    document.getElementById("admin-participant").hidden = !(priv && isAdmin());
    $("#admin-participant input").prop("required", priv && isAdmin());
    var submit = document.getElementById("booking-submit");
    submit.hidden = !(priv || (school && !closed));
    if (submit.getAttribute("aria-busy") !== "true") submit.disabled = school && !hasOpenWeek();
    updateSummary();
  }

  function selectType(type) {
    var input = document.querySelector('input[name=sessionType][value="' + type + '"]');
    if (!input) return;
    input.checked = true;
    showType(type);
  }

  function resetForm() {
    var form = document.getElementById("booking-form");
    form.reset();
    $(form).validate().resetForm();
    $(form).find(".is-invalid").removeClass("is-invalid").removeAttr("aria-invalid");
    if (state.datePicker) state.datePicker.clear();
    resetInstructor();
    hideFieldNote("week-error");
    hideFieldNote("submit-error");
    ["participant-phone", "school-phone"].forEach(function (id) {
      var iti = window.intlTelInputGlobals.getInstance(document.getElementById(id));
      if (iti) iti.setNumber("");
    });
    showType(null);
  }

  /* ---------- my bookings ---------- */

  function weekDates(b) {
    if (b.week_start_date && b.week_end_date) return Utils.formatWeek(b.week_start_date, b.week_end_date);
    var match = null;
    state.weeks.forEach(function (w) { if (b.week_label && w.label === b.week_label) match = w; });
    return match ? Utils.formatWeek(match.start_date, match.end_date) : "";
  }

  function timeRange(b) {
    var hours = parseInt(b.num_of_hours, 10) || 0;
    var startH = Utils.hourOf(b.start_time);
    return Utils.formatTime(b.start_time) + (isFinite(startH) && hours ? "–" + Utils.pad(startH + hours) + ":00" : "");
  }

  /*
   * Customers cannot cancel a private lesson once it has started, nor a ski-school sign-up once
   * its week has begun (the API answers 409 booking_started); the admin still can. "Now" is
   * Sarajevo time, like the API's.
   */
  function hasStarted(b) {
    var now = Utils.zoneNow();
    if (b.session_type === "Ski_school") return !!b.week_start_date && b.week_start_date <= now.date;
    if (!b.date) return false;
    if (b.date !== now.date) return b.date < now.date;
    var m = /^(\d{1,2}):(\d{2})/.exec(b.start_time || "");
    return !m || now.hour * 60 + now.minute >= Number(m[1]) * 60 + Number(m[2]);
  }

  function cancelControl(b) {
    if (isAdmin() || !hasStarted(b)) {
      return '<button type="button" class="btn btn-outline-danger" data-cancel="' + esc(b.id) + '">' + esc(t("Otkaži rezervaciju")) + "</button>";
    }
    var text = b.session_type === "Ski_school"
      ? t("Sedmica je počela, pa prijavu više nije moguće otkazati.")
      : t("Čas je počeo, pa ga više nije moguće otkazati.");
    return '<p class="booking-locked">' + esc(text) + " " +
      t('<a href="{contact}">Kontaktirajte nas</a> ako trebate pomoć.', { contact: esc(Router.urlFor("contact")) }) + "</p>";
  }

  /* Title and "when" of a booking: the card header and the cancel dialog. */
  function bookingHeadline(b) {
    if (b.session_type === "Ski_school") {
      return { title: t("Škola skijanja"), when: weekDates(b) || b.week_label || "" };
    }
    return { title: t("Privatni čas"), when: [dayLabel(b.date), timeRange(b)].filter(Boolean).join(" · ") };
  }

  function bookingCard(b) {
    var rows = [];
    var head = bookingHeadline(b);
    if (b.session_type === "Ski_school") {
      rows.push([t("Polaznik"), [b.first_name, b.last_name].filter(Boolean).join(" ")]);
      rows.push([t("Datum rođenja"), Utils.formatDate(b.date_of_birth)]);
      rows.push([t("Nivo"), levelLabel(b.ski_level)]);
      rows.push([t("Telefon"), Utils.formatPhone(b.phone_number)]);
      if (b.address) rows.push([t("Adresa"), b.address]);
      rows.push([t("Vegetarijanska ishrana"), String(b.is_vegetarian) === "1" ? t("Da") : t("Ne")]);
      if (b.allergies) rows.push([t("Napomene"), b.allergies]);
    } else {
      var participant = [b.participant_first_name, b.participant_last_name].filter(Boolean).join(" ");
      if (participant) {
        // Phone bookings made by the admin for someone else.
        rows.push([t("Polaznik"), participant]);
        if (b.participant_phone) rows.push([t("Telefon polaznika"), Utils.formatPhone(b.participant_phone)]);
      }
      rows.push([t("Instruktor"), [b.instructor_name, b.instructor_surname].filter(Boolean).join(" ")]);
      rows.push([t("Vrsta"), I18n.content(b.service_name), langOf(b.service_name)]);
      var hours = parseInt(b.num_of_hours, 10) || 0;
      rows.push([t("Trajanje"), hours ? Utils.hoursLabel(hours) : ""]);
    }
    return '<article class="booking-card" data-booking-id="' + esc(b.id) + '">' +
      "<header><h3>" + esc(head.title) + "</h3>" +
      (head.when ? '<p class="booking-when">' + esc(head.when) + "</p>" : "") + "</header><dl>" +
      rows.filter(function (r) { return r[1]; }).map(function (r) {
        return "<div><dt>" + esc(r[0]) + "</dt><dd" + (r[2] ? ' lang="' + r[2] + '"' : "") + ">" + esc(r[1]) + "</dd></div>";
      }).join("") +
      "</dl>" +
      cancelControl(b) +
      "</article>";
  }

  function loadMyBookings() {
    var section = document.getElementById("my-bookings");
    var list = document.getElementById("my-bookings-list");
    var jump = document.getElementById("my-bookings-jump");
    state.myBookings = {};
    if (!Session.hasRole("user", "admin")) {
      section.hidden = true;
      jump.hidden = true;
      list.innerHTML = "";
      return Promise.resolve();
    }
    return Api.get("me/bookings").then(function (bookings) {
      bookings = Array.isArray(bookings) ? bookings : [];
      bookings.forEach(function (b) { state.myBookings[String(b.id)] = b; });
      section.hidden = bookings.length === 0;
      // The list is below the form: on a phone this is the way to it.
      jump.hidden = bookings.length === 0;
      document.getElementById("my-bookings-count").textContent = bookings.length ? "(" + bookings.length + ")" : "";
      list.innerHTML = bookings.map(bookingCard).join("");
    }).catch(function (err) {
      jump.hidden = true;
      if (err.handled) return;
      section.hidden = false;
      list.innerHTML = UI.errorState(err.message || t("Nije moguće učitati vaše rezervacije."));
    });
  }

  /* ---------- submit ---------- */

  function submitPrivate() {
    var start = document.getElementById("booking-start").value;
    if (!start) return null;
    var payload = {
      instructor_id: parseInt(document.getElementById("booking-instructor-select").value, 10),
      service_id: parseInt(document.getElementById("booking-service").value, 10),
      date: document.getElementById("booking-date").value,
      start_time: start,
      num_of_hours: parseInt(document.getElementById("booking-hours").value, 10)
    };
    if (isAdmin()) {
      payload.participant_first_name = $("#participant-first-name").val().trim();
      payload.participant_last_name = $("#participant-last-name").val().trim();
      payload.participant_phone = window.phoneForApi(document.getElementById("participant-phone"));
    }
    return Api.post("bookings", I18n.withLang(payload));
  }

  function submitSchool() {
    // The API picks the ski-school service (price) from ski_level.
    var payload = {
      week_id: parseInt(document.getElementById("school-week").value, 10),
      first_name: $("#school-first-name").val().trim(),
      last_name: $("#school-last-name").val().trim(),
      phone_number: window.phoneForApi(document.getElementById("school-phone")),
      date_of_birth: $("#school-dob").val(),
      ski_level: $("#school-level").val(),
      address: $("#school-address").val().trim(),
      is_vegetarian: parseInt($("input[name=isVegetarian]:checked").val() || "0", 10),
      allergies: $("#school-allergies").val().trim()
    };
    return Api.post("bookings/ski-school", I18n.withLang(payload));
  }

  /* ---------- lifecycle ---------- */

  function onCreate(root) {
    var form = document.getElementById("booking-form");

    window.initPhoneInput(document.getElementById("participant-phone"));
    window.initPhoneInput(document.getElementById("school-phone"));

    var dob = document.getElementById("school-dob");
    dob.max = Utils.isoDate(Utils.today());
    var minDob = Utils.today();
    minDob.setFullYear(minDob.getFullYear() - 90);
    dob.min = Utils.isoDate(minDob);

    $.validator.addMethod("pastDate", function (value, el) {
      if (this.optional(el)) return true;
      var d = Utils.parseIsoDate(value);
      return !!d && d <= Utils.today() && d >= Utils.parseIsoDate(el.min);
    }, t("Unesite ispravan datum rođenja."));
    // A date after today has its own message (the field's max attribute gives the same one).
    $.validator.addMethod("notFuture", function (value, el) {
      if (this.optional(el)) return true;
      var d = Utils.parseIsoDate(value);
      return !d || d <= Utils.today();
    }, t("Datum rođenja ne može biti u budućnosti."));

    function altOf(el) {
      // flatpickr hides the real date input and shows its own "alt" input instead.
      return el.id === "booking-date" && state.datePicker && state.datePicker.altInput ? state.datePicker.altInput : el;
    }

    $(form).validate({
      ignore: ":disabled, :hidden:not(#booking-date)",
      highlight: function (el) { $(altOf(el)).addClass("is-invalid").attr("aria-invalid", "true"); $(el).attr("aria-invalid", "true"); },
      unhighlight: function (el) { $(altOf(el)).removeClass("is-invalid").removeAttr("aria-invalid"); $(el).removeAttr("aria-invalid"); },
      rules: {
        sessionType: { required: true },
        service: { required: true },
        sessionDate: { required: true },
        instructor: { required: true },
        hours: { required: true },
        participantFirstName: { required: true, maxlength: 100 },
        participantLastName: { required: true, maxlength: 100 },
        participantPhone: { required: true, phoneValid: true },
        week: { required: true },
        firstName: { required: true, maxlength: 100 },
        lastName: { required: true, maxlength: 100 },
        dateOfBirth: { required: true, notFuture: true, pastDate: true },
        skiLevel: { required: true },
        phoneNumber: { required: true, phoneValid: true }
      },
      messages: {
        sessionType: t("Izaberite vrstu rezervacije."),
        service: t("Izaberite vrstu časa."),
        sessionDate: t("Izaberite datum."),
        instructor: t("Izaberite instruktora."),
        hours: t("Izaberite trajanje."),
        participantFirstName: { required: t("Unesite ime polaznika.") },
        participantLastName: { required: t("Unesite prezime polaznika.") },
        participantPhone: { required: t("Unesite broj telefona polaznika.") },
        week: t("Izaberite sedmicu."),
        firstName: { required: t("Unesite ime polaznika.") },
        lastName: { required: t("Unesite prezime polaznika.") },
        dateOfBirth: { required: t("Unesite datum rođenja."), max: t("Datum rođenja ne može biti u budućnosti.") },
        skiLevel: t("Izaberite nivo skijanja."),
        phoneNumber: { required: t("Unesite broj telefona.") }
      }
    });

    state.datePicker = window.flatpickr(document.getElementById("booking-date"), {
      // English pages: flatpickr's own English, weeks from Monday; "Mon 7 Dec 2026".
      locale: I18n.lang === "en" ? { firstDayOfWeek: 1 } : window.flatpickr.l10ns.bs || "default",
      dateFormat: "Y-m-d",
      altInput: true,
      altFormat: I18n.lang === "en" ? "D j M Y" : "D d.m.Y.",
      monthSelectorType: "static",
      now: Utils.today(),
      minDate: firstBookableDay(),
      maxDate: lastBookableDay(),
      disable: [isDayDisabled],
      disableMobile: true,
      onChange: function (dates, dateStr) {
        onDateChange(dateStr);
        $(form).validate().element("#booking-date");
      }
    });
    // The visible input is the one people use: give it the label and the error, and leave
    // "required" on the real input only (a second required field caused a duplicate message).
    var alt = state.datePicker.altInput;
    if (alt) {
      alt.id = "booking-date-display";
      alt.removeAttribute("required");
      alt.setAttribute("aria-describedby", "booking-date-error");
      root.querySelector('label[for="booking-date"]').setAttribute("for", "booking-date-display");
    }

    $(form).on("change", "input[name=sessionType]", function () {
      showType(this.value);
    });
    $("#booking-instructor-select").on("change", onInstructorChange);
    $("#booking-service, #booking-hours, #school-week, #school-level").on("change", updateSummary);
    $("#school-week").on("change", function () { hideFieldNote("week-error"); });
    $("#my-bookings-jump").on("click", function () {
      var section = document.getElementById("my-bookings");
      section.scrollIntoView({ behavior: "smooth", block: "start" });
      document.getElementById("my-bookings-title").focus({ preventScroll: true });
    });
    $("#participant-first-name, #participant-last-name, #participant-phone").on("input change", updateSummary);
    $("#start-slots").on("click", ".slot:not([disabled])", function () { selectSlot(this); });
    $("#start-slots").on("keydown", ".slot", function (e) {
      var keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: "first", End: "last" };
      if (!Object.prototype.hasOwnProperty.call(keys, e.key)) return;
      var slots = $("#start-slots .slot:not([disabled])");
      var step = keys[e.key];
      var i = step === "first" ? 0 : step === "last" ? slots.length - 1 : slots.index(this) + step;
      if (i >= 0 && i < slots.length) { slots[i].focus(); selectSlot(slots[i]); }
      e.preventDefault();
    });

    $(form).on("submit", function (e) {
      e.preventDefault();
      var type = currentType();
      var valid = $(form).valid();
      var promise = null;
      if (type === "privateInstruction") {
        if (!document.getElementById("booking-start").value) {
          // Only once start times are on screen (an instructor is chosen); before that the earlier fields say what is missing.
          if (document.getElementById("booking-instructor-select").value) showFieldNote("start-error", t("Izaberite početak."));
          valid = false;
        }
        if (valid) promise = submitPrivate();
      } else if (type === "skiSchool" && valid) {
        promise = submitSchool();
      }
      if (!promise) return;
      hideFieldNote("submit-error");

      UI.busy("#booking-submit", promise, t("Slanje rezervacije…")).then(function (res) {
        UI.toast.success(type === "skiSchool" ? t("Prijava za školu skijanja je zaprimljena.") : t("Privatni čas je rezervisan."));
        state.preferredInstructor = null;
        resetForm();
        loadWeeks();
        loadDays();
        var newId = res && res.booking_id !== undefined && res.booking_id !== null ? String(res.booking_id) : null;
        loadMyBookings().then(function () {
          var s = document.getElementById("my-bookings");
          if (s.hidden) return;
          s.scrollIntoView({ behavior: "smooth", block: "start" });
          var card = newId && s.querySelector('.booking-card[data-booking-id="' + newId.replace(/[^\w-]/g, "") + '"]');
          if (card) {
            card.classList.add("is-new");
            setTimeout(function () { card.classList.remove("is-new"); }, 4000);
          }
        });
      }).catch(function (err) {
        // A start time taken in the meantime, or a week that filled up: said where the choice is made.
        if (err.status === 409 && type === "privateInstruction" && err.code !== "too_many_bookings") {
          loadDays().then(function () {
            if (!document.getElementById("booking-date").value) {
              // The day is no longer bookable (the calendar dropped it).
              var v = $(form).validate();
              v.showErrors({ sessionDate: err.message });
              v.invalid.sessionDate = true;
              (state.datePicker.altInput || document.getElementById("booking-date")).scrollIntoView({ behavior: "smooth", block: "center" });
              return null;
            }
            return onInstructorChange().then(function () {
              showFieldNote("start-error", err.message, "start-slots");
            });
          });
          return;
        }
        if (err.status === 409 && type === "skiSchool" && err.code === "already_signed_up") {
          // The same child is already signed up for this week (e.g. the form was sent twice).
          showFieldNote("submit-error", err.message, "booking-submit");
          return;
        }
        if (err.status === 409 && type === "skiSchool" && err.code !== "too_many_signups") {
          loadWeeks().then(function () {
            if (hasOpenWeek()) showFieldNote("week-error", err.message, "school-week");
          });
          return;
        }
        Api.report(err, t("Rezervacija nije uspjela."));
      });
    });

    $(root).on("click", "[data-cancel]", function () {
      var id = this.getAttribute("data-cancel");
      var booking = state.myBookings[id];
      var what = "";
      if (booking) {
        var head = bookingHeadline(booking);
        var who = booking.session_type === "Ski_school"
          ? [booking.first_name, booking.last_name].filter(Boolean).join(" ")
          : [booking.instructor_name, booking.instructor_surname].filter(Boolean).join(" ");
        what = [head.title, head.when, who].filter(Boolean).join(", ");
      }
      var message = what ? t("Želite li otkazati rezervaciju: {what}?", { what: what }) : t("Želite li otkazati ovu rezervaciju?");
      UI.confirm(message, { confirmText: t("Otkaži rezervaciju"), title: t("Otkazivanje"), cancelText: t("@cancel-booking:Odustani") }).then(function (ok) {
        if (!ok) return;
        Api.del("bookings/" + encodeURIComponent(id)).then(function (res) {
          UI.toast.success(I18n.serverText(res && res.message, t("Rezervacija je otkazana.")));
          loadMyBookings();
          loadWeeks();
          loadDays();
        }).catch(function (err) {
          Api.report(err, t("Rezervaciju nije moguće otkazati."));
          // Started in the meantime (booking_started) or already cancelled elsewhere: show the current list.
          if (err.status === 409 || err.status === 404) loadMyBookings();
        });
      });
    });
    $(root).on("click", "[data-action=retry]", loadMyBookings);
  }

  /*
   * Optional parameters (links from the team and price pages):
   *   #booking/instructor=3   preselects private lesson and that instructor once a date is picked
   *   #booking/type=skiSchool | type=privateInstruction, service=82, level=početnik
   */
  function onReady(root, params) {
    params = params || {};
    var loggedIn = Session.isLoggedIn();
    var canBook = Session.hasRole("user", "admin");
    document.getElementById("booking-login").hidden = loggedIn;
    document.getElementById("booking-instructor").hidden = !(loggedIn && !canBook);
    document.getElementById("booking-form").hidden = !canBook;
    if (!canBook) {
      document.getElementById("my-bookings").hidden = true;
      document.getElementById("my-bookings-list").innerHTML = "";
      return;
    }
    state.preferredInstructor = /^\d+$/.test(params.instructor || "") ? params.instructor : null;
    state.preferredService = /^\d+$/.test(params.service || "") ? params.service : null;
    var type = params.type === "skiSchool" || params.type === "privateInstruction" ? params.type : null;
    if (state.preferredInstructor || state.preferredService) type = "privateInstruction";

    if (state.datePicker) state.datePicker.now = Utils.today();
    resetForm();
    redrawCalendar();
    loadDays();
    loadServices();
    var weeks = loadWeeks();
    if (type) {
      selectType(type);
      if (type === "skiSchool" && (params.level === "početnik" || params.level === "napredni")) {
        document.getElementById("school-level").value = params.level;
      }
    }
    weeks.then(function () { showType(currentType()); });
    loadMyBookings();
  }

  window.Pages = window.Pages || {};
  window.Pages.booking = { onCreate: onCreate, onReady: onReady };
})();
