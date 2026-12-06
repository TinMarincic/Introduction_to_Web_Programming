/*
 * Booking: private lessons (date -> available instructor -> free start slot -> duration)
 * and ski-school weeks, plus the visitor's own bookings with cancellation.
 * The API re-checks availability, conflicts, capacity and permissions on every request.
 * All "today" and "now" decisions use Sarajevo time (Utils.zoneNow), like the API.
 */
(function () {
  "use strict";
  var esc = Utils.esc;
  var C = window.AppConfig;

  var state = {
    services: [],      // private_instruction services offered in the select
    allServices: [],   // every service (ski-school prices for the summary)
    weeks: [],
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
      html += '<option value="' + esc(o.value) + '"' + (o.disabled ? " disabled" : "") + ">" + esc(o.label) + "</option>";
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
    setOptions(document.getElementById("booking-instructor-select"), text || "Prvo izaberite datum", [], true);
    var note = document.getElementById("instructor-note");
    note.hidden = true;
    note.textContent = "";
    state.instructors = {};
    resetSlots("Prvo izaberite instruktora");
  }

  function resetSlots(text, loading) {
    state.busy = [];
    document.getElementById("booking-start").value = "";
    document.getElementById("start-error").hidden = true;
    document.getElementById("start-slots").innerHTML = loading
      ? '<div class="slot-placeholder">' + UI.loading(text, true) + "</div>"
      : '<span class="slot-placeholder">' + esc(text) + "</span>";
    resetHours("Prvo izaberite početak");
  }

  function resetHours(text) {
    setOptions(document.getElementById("booking-hours"), text, [], true);
    updateSummary();
  }

  function onDateChange(dateStr) {
    var seq = ++state.seq;
    if (!dateStr) { resetInstructor(); return; }
    resetInstructor("Učitavanje instruktora…");
    var req = Api.get("instructors/available?date=" + encodeURIComponent(dateStr), { auth: false });
    slowUnder("booking-instructor-select", req);
    req.then(function (list) {
      if (seq !== state.seq) return;
      var select = document.getElementById("booking-instructor-select");
      var options = (Array.isArray(list) ? list : []).map(function (i) {
        var name = [i.name, i.surname].filter(Boolean).join(" ");
        state.instructors[i.id] = name;
        return { value: i.id, label: name };
      });
      var note = document.getElementById("instructor-note");
      if (!options.length) {
        setOptions(select, "Nema slobodnih instruktora", [], true);
        note.textContent = "Za ovaj datum nema slobodnih instruktora. Izaberite drugi datum.";
        note.hidden = false;
        return;
      }
      setOptions(select, "Izaberite instruktora", options, false);
      var preferred = state.preferredInstructor;
      if (preferred) {
        if (options.some(function (o) { return String(o.value) === String(preferred); })) {
          select.value = String(preferred);
          $(select).trigger("change");
        } else {
          note.textContent = "Instruktor kojeg ste izabrali nije slobodan ovog dana. Izaberite drugog instruktora ili drugi datum.";
          note.hidden = false;
        }
      }
    }).catch(function (err) {
      if (seq !== state.seq) return;
      resetInstructor("Instruktori nisu učitani");
      Api.report(err, "Nije moguće učitati instruktore.");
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
    if (!instructorId || !date) { resetSlots("Prvo izaberite instruktora"); return; }
    resetSlots("Učitavanje termina…", true);
    Api.get("instructors/" + encodeURIComponent(instructorId) + "/busy?date=" + encodeURIComponent(date), { auth: false })
      .then(function (busy) {
        if (seq !== state.seq) return;
        state.busy = (Array.isArray(busy) ? busy : []).map(function (b) {
          return { start: Utils.hourOf(b.start_time), hours: parseInt(b.num_of_hours, 10) || 0 };
        }).filter(function (b) { return isFinite(b.start) && b.hours > 0; });
        renderSlots(date);
      })
      .catch(function (err) {
        if (seq !== state.seq) return;
        resetSlots("Termini nisu učitani");
        Api.report(err, "Nije moguće učitati termine.");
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
        (taken ? '<span class="slot-state">zauzeto</span>' : isPast ? '<span class="slot-state">prošlo</span>' : "") +
        "</button>";
      if (!disabled) free++;
    }
    var box = document.getElementById("start-slots");
    if (!free) {
      box.innerHTML = '<span class="slot-placeholder">' +
        (past ? "Za danas više nema slobodnih termina. Izaberite drugi datum." : "Instruktor nema slobodnih termina ovog dana.") + "</span>";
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
    document.getElementById("start-error").hidden = true;

    var booked = bookedHours();
    var options = [];
    for (var d = 1; d <= C.BOOKING_MAX_HOURS; d++) {
      if (hour + d > C.BOOKING_CLOSING_HOUR) break;
      if (booked[hour + d - 1]) break;
      options.push({ value: d, label: Utils.hoursLabel(d) + " (do " + Utils.pad(hour + d) + ":00)" });
    }
    setOptions(document.getElementById("booking-hours"), "Izaberite trajanje", options, false);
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
      var day = Utils.parseIsoDate(date);
      var startH = Utils.hourOf(start);
      var price = priceOf(service);
      return [
        state.instructors[instructorId] || "",
        (day ? Utils.weekdayName(day, true) + " " : "") + Utils.formatDate(date),
        start + "–" + Utils.pad(startH + hours) + ":00",
        service.name,
        price === null ? "cijena na upit" : (price * hours) + " KM"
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
        "Škola skijanja",
        Utils.formatRange(week.start_date, week.end_date),
        level === "početnik" ? "Početnik" : level === "napredni" ? "Napredni" : level,
        schoolPrice === null ? "cijena na upit" : schoolPrice + " KM"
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
    var parts = summaryParts();
    // Phone booking (admin): the summary starts with the client it is made for.
    if (parts && isAdmin() && currentType() === "privateInstruction") {
      var who = [$("#participant-first-name").val(), $("#participant-last-name").val()].map(function (v) { return String(v || "").trim(); })
        .filter(Boolean).join(" ");
      var phoneEl = document.getElementById("participant-phone");
      var iti = window.intlTelInputGlobals && window.intlTelInputGlobals.getInstance(phoneEl);
      var phone = phoneEl.value.trim() && iti && iti.isValidNumber() ? window.phoneForApi(phoneEl) : phoneEl.value.trim();
      if (who) parts.unshift(who + (phone ? " (" + phone + ")" : ""));
    }
    box.hidden = !parts;
    box.textContent = parts ? parts.filter(Boolean).join(" · ") : "";
  }

  /* ---------- ski school ---------- */

  function renderWeeks() {
    var select = document.getElementById("school-week");
    var previous = select.value;
    if (!state.weeks.length) {
      setOptions(select, "Trenutno nema otvorenih termina", [], true);
      return;
    }
    var options = state.weeks.map(function (w) {
      var left = parseInt(w.spots_left, 10);
      var label = Utils.formatRange(w.start_date, w.end_date) + " · " + Utils.spotsLabel(isFinite(left) ? left : 0);
      return { value: w.id, label: label, disabled: !(left > 0) };
    });
    setOptions(select, "Izaberite sedmicu", options, false);
    if (previous && options.some(function (o) { return String(o.value) === previous && !o.disabled; })) select.value = previous;
  }

  function loadWeeks() {
    var select = document.getElementById("school-week");
    if (!state.weeks.length) setOptions(select, "Učitavanje termina…", [], true);
    var req = Api.get("ski-school/weeks", { auth: false });
    slowUnder("school-week", req);
    return req.then(function (weeks) {
      state.weeks = (Array.isArray(weeks) ? weeks : []).slice().sort(function (a, b) {
        return String(a.start_date).localeCompare(String(b.start_date));
      });
      renderWeeks();
    }).catch(function (err) {
      state.weeks = [];
      setOptions(select, "Termini nisu učitani", [], true);
      Api.report(err, "Nije moguće učitati termine škole skijanja.");
    });
  }

  function loadServices() {
    var select = document.getElementById("booking-service");
    setOptions(select, "Učitavanje usluga…", [], true);
    var req = Api.get("api/services", { auth: false });
    slowUnder("booking-service", req);
    return req.then(function (services) {
      state.allServices = Array.isArray(services) ? services : [];
      state.services = state.allServices.filter(function (s) { return s.category === "private_instruction"; });
      setOptions(select, state.services.length ? "Izaberite vrstu časa" : "Nema dostupnih usluga",
        state.services.map(function (s) {
          var price = priceOf(s);
          return { value: s.id, label: s.name + (price === null ? "" : " · " + price + " KM/sat") };
        }), !state.services.length);
      if (state.preferredService && serviceById(state.preferredService)) select.value = String(state.preferredService);
      updateSummary();
    }).catch(function (err) {
      setOptions(select, "Usluge nisu učitane", [], true);
      Api.report(err, "Nije moguće učitati usluge.");
    });
  }

  /* ---------- form switching and reset ---------- */

  function showType(type) {
    var priv = type === "privateInstruction";
    var school = type === "skiSchool";
    var pf = document.getElementById("private-fields");
    var sf = document.getElementById("school-fields");
    pf.hidden = !priv; pf.disabled = !priv;
    sf.hidden = !school; sf.disabled = !school;
    document.getElementById("admin-participant").hidden = !(priv && isAdmin());
    $("#admin-participant input").prop("required", priv && isAdmin());
    var submit = document.getElementById("booking-submit");
    submit.hidden = !(priv || school);
    submit.disabled = school && !state.weeks.some(function (w) { return parseInt(w.spots_left, 10) > 0; });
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
    ["participant-phone", "school-phone"].forEach(function (id) {
      var iti = window.intlTelInputGlobals.getInstance(document.getElementById(id));
      if (iti) iti.setNumber("");
    });
    showType(null);
  }

  /* ---------- my bookings ---------- */

  function weekDates(b) {
    if (b.week_start_date && b.week_end_date) return Utils.formatRange(b.week_start_date, b.week_end_date);
    var match = null;
    state.weeks.forEach(function (w) { if (b.week_label && w.label === b.week_label) match = w; });
    return match ? Utils.formatRange(match.start_date, match.end_date) : "";
  }

  function bookingCard(b) {
    var rows = [];
    var title;
    if (b.session_type === "Ski_school") {
      var dates = weekDates(b);
      title = "Škola skijanja";
      rows.push(["Sedmica", dates || b.week_label]);
      rows.push(["Polaznik", [b.first_name, b.last_name].filter(Boolean).join(" ")]);
      rows.push(["Datum rođenja", Utils.formatDate(b.date_of_birth)]);
      rows.push(["Nivo", b.ski_level]);
      rows.push(["Telefon", Utils.formatPhone(b.phone_number)]);
      if (b.address) rows.push(["Adresa", b.address]);
      rows.push(["Vegetarijanska ishrana", String(b.is_vegetarian) === "1" ? "Da" : "Ne"]);
      if (b.allergies) rows.push(["Napomene", b.allergies]);
    } else {
      title = "Privatni čas";
      var participant = [b.participant_first_name, b.participant_last_name].filter(Boolean).join(" ");
      if (participant) {
        // Phone bookings made by the admin for someone else.
        rows.push(["Polaznik", participant]);
        if (b.participant_phone) rows.push(["Telefon polaznika", Utils.formatPhone(b.participant_phone)]);
      }
      rows.push(["Instruktor", [b.instructor_name, b.instructor_surname].filter(Boolean).join(" ")]);
      rows.push(["Vrsta", b.service_name]);
      var day = Utils.parseIsoDate(b.date);
      rows.push(["Datum", (day ? Utils.weekdayName(day, true) + " " : "") + Utils.formatDate(b.date)]);
      var hours = parseInt(b.num_of_hours, 10) || 0;
      var startH = Utils.hourOf(b.start_time);
      rows.push(["Vrijeme", Utils.formatTime(b.start_time) + (isFinite(startH) && hours ? "–" + Utils.pad(startH + hours) + ":00" : "")]);
      rows.push(["Trajanje", hours ? Utils.hoursLabel(hours) : ""]);
    }
    return '<article class="booking-card">' +
      "<header><h3>" + esc(title) + "</h3></header><dl>" +
      rows.filter(function (r) { return r[1]; }).map(function (r) {
        return "<div><dt>" + esc(r[0]) + "</dt><dd>" + esc(r[1]) + "</dd></div>";
      }).join("") +
      "</dl>" +
      '<button type="button" class="btn btn-outline-danger btn-sm" data-cancel="' + esc(b.id) + '">Otkaži rezervaciju</button>' +
      "</article>";
  }

  function loadMyBookings() {
    var section = document.getElementById("my-bookings");
    var list = document.getElementById("my-bookings-list");
    if (!Session.hasRole("user", "admin")) {
      section.hidden = true;
      list.innerHTML = "";
      return Promise.resolve();
    }
    return Api.get("me/bookings").then(function (bookings) {
      bookings = Array.isArray(bookings) ? bookings : [];
      section.hidden = bookings.length === 0;
      list.innerHTML = bookings.map(bookingCard).join("");
    }).catch(function (err) {
      if (err.handled) return;
      section.hidden = false;
      list.innerHTML = UI.errorState(err.message || "Nije moguće učitati vaše rezervacije.");
    });
  }

  /* ---------- submit ---------- */

  function submitPrivate() {
    var start = document.getElementById("booking-start").value;
    if (!start) {
      document.getElementById("start-error").hidden = false;
      return null;
    }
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
    return Api.post("bookings", payload);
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
    return Api.post("bookings/ski-school", payload);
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
    }, "Unesite ispravan datum rođenja.");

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
        dateOfBirth: { required: true, pastDate: true },
        skiLevel: { required: true },
        phoneNumber: { required: true, phoneValid: true }
      },
      messages: {
        sessionType: "Izaberite vrstu rezervacije.",
        service: "Izaberite vrstu časa.",
        sessionDate: "Izaberite datum.",
        instructor: "Izaberite instruktora.",
        hours: "Izaberite trajanje.",
        participantFirstName: { required: "Unesite ime polaznika." },
        participantLastName: { required: "Unesite prezime polaznika." },
        participantPhone: { required: "Unesite broj telefona polaznika." },
        week: "Izaberite sedmicu.",
        firstName: { required: "Unesite ime polaznika." },
        lastName: { required: "Unesite prezime polaznika." },
        dateOfBirth: { required: "Unesite datum rođenja." },
        skiLevel: "Izaberite nivo skijanja.",
        phoneNumber: { required: "Unesite broj telefona." }
      }
    });

    state.datePicker = window.flatpickr(document.getElementById("booking-date"), {
      locale: window.flatpickr.l10ns.bs || "default",
      dateFormat: "Y-m-d",
      altInput: true,
      altFormat: "D, d.m.Y.",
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
          document.getElementById("start-error").hidden = false;
          valid = false;
        }
        if (valid) promise = submitPrivate();
      } else if (type === "skiSchool" && valid) {
        promise = submitSchool();
      }
      if (!promise) return;

      UI.busy("#booking-submit", promise, "Slanje rezervacije…").then(function () {
        UI.toast.success(type === "skiSchool" ? "Prijava za školu skijanja je zaprimljena." : "Privatni čas je rezervisan.");
        state.preferredInstructor = null;
        resetForm();
        loadWeeks();
        loadDays();
        loadMyBookings().then(function () {
          var s = document.getElementById("my-bookings");
          if (!s.hidden) s.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      }).catch(function (err) {
        Api.report(err, "Rezervacija nije uspjela.");
        if (err.status === 409 && type === "privateInstruction") {
          onInstructorChange();
          loadDays();
        }
        if (err.status === 409 && type === "skiSchool") loadWeeks();
      });
    });

    $(root).on("click", "[data-cancel]", function () {
      var id = this.getAttribute("data-cancel");
      UI.confirm("Želite li otkazati ovu rezervaciju?", { confirmText: "Otkaži rezervaciju", title: "Otkazivanje" }).then(function (ok) {
        if (!ok) return;
        Api.del("bookings/" + encodeURIComponent(id)).then(function (res) {
          UI.toast.success((res && res.message) || "Rezervacija je otkazana.");
          loadMyBookings();
          loadWeeks();
          loadDays();
        }).catch(function (err) { Api.report(err, "Rezervaciju nije moguće otkazati."); });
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
