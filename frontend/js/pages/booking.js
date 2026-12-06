/*
 * Booking: private lessons (date -> available instructor -> free start slot -> duration)
 * and ski-school weeks, plus the visitor's own bookings with cancellation.
 * The API re-checks availability, conflicts, capacity and permissions on every request.
 */
(function () {
  "use strict";
  var esc = Utils.esc;
  var C = window.AppConfig;

  var state = {
    services: [],
    weeks: [],
    busy: [],          // [{start: hour, hours: n}] for the selected instructor/date
    seq: 0,            // ignores responses that arrive after the selection changed
    datePicker: null
  };

  /* ---------- helpers ---------- */

  function isAdmin() { return Session.hasRole("admin"); }

  function lastBookableDay() {
    // Current week and next week (until Sunday of next week).
    var t = Utils.today();
    var daysToSunday = (7 - t.getDay()) % 7;
    return Utils.addDays(t, daysToSunday + 7);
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

  /* ---------- private lesson: cascading fields ---------- */

  function resetInstructor(text) {
    setOptions(document.getElementById("booking-instructor-select"), text || "Prvo izaberite datum", [], true);
    var note = document.getElementById("instructor-note");
    note.hidden = true;
    note.textContent = "";
    resetSlots("Prvo izaberite instruktora");
  }

  function resetSlots(text) {
    state.busy = [];
    document.getElementById("booking-start").value = "";
    document.getElementById("start-error").hidden = true;
    document.getElementById("start-slots").innerHTML = '<span class="slot-placeholder">' + esc(text) + "</span>";
    resetHours("Prvo izaberite početak");
  }

  function resetHours(text) {
    setOptions(document.getElementById("booking-hours"), text, [], true);
  }

  function onDateChange(dateStr) {
    var seq = ++state.seq;
    if (!dateStr) { resetInstructor(); return; }
    resetInstructor("Učitavanje instruktora…");
    Api.get("instructors/available?date=" + encodeURIComponent(dateStr), { auth: false }).then(function (list) {
      if (seq !== state.seq) return;
      var select = document.getElementById("booking-instructor-select");
      var options = (Array.isArray(list) ? list : []).map(function (i) {
        return { value: i.id, label: [i.name, i.surname].filter(Boolean).join(" ") };
      });
      if (!options.length) {
        setOptions(select, "Nema slobodnih instruktora", [], true);
        var note = document.getElementById("instructor-note");
        note.textContent = "Za ovaj datum nema slobodnih instruktora ili skijalište ne radi. Izaberite drugi datum.";
        note.hidden = false;
        return;
      }
      setOptions(select, "Izaberite instruktora", options, false);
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
    if (!instructorId || !date) { resetSlots("Prvo izaberite instruktora"); return; }
    resetSlots("Učitavanje termina…");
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
    var isToday = date === Utils.isoDate(new Date());
    var nowHour = new Date().getHours();
    var html = "";
    var any = false;
    for (var h = C.BOOKING_FIRST_HOUR; h <= C.BOOKING_LAST_START_HOUR; h++) {
      var label = Utils.pad(h) + ":00";
      var past = isToday && h <= nowHour;
      var taken = !!booked[h];
      var disabled = past || taken;
      if (!disabled) any = true;
      html += '<button type="button" class="slot" role="radio" aria-checked="false" data-hour="' + h + '"' +
        (disabled ? ' disabled aria-disabled="true"' : "") + ">" +
        '<span class="slot-time">' + label + "</span>" +
        (taken ? '<span class="slot-state">zauzeto</span>' : past ? '<span class="slot-state">prošlo</span>' : "") +
        "</button>";
    }
    var box = document.getElementById("start-slots");
    if (!any) {
      box.innerHTML = '<span class="slot-placeholder">Instruktor nema slobodnih termina ovog dana.</span>';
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
  }

  /* ---------- ski school ---------- */

  function renderWeeks() {
    var select = document.getElementById("school-week");
    if (!state.weeks.length) {
      setOptions(select, "Trenutno nema otvorenih termina", [], true);
      return;
    }
    var options = state.weeks.map(function (w) {
      var left = parseInt(w.spots_left, 10);
      var label = (w.label || (Utils.formatDate(w.start_date) + " – " + Utils.formatDate(w.end_date))) +
        " · " + Utils.spotsLabel(isFinite(left) ? left : 0);
      return { value: w.id, label: label, disabled: !(left > 0) };
    });
    setOptions(select, "Izaberite sedmicu", options, false);
  }

  function loadWeeks() {
    return Api.get("ski-school/weeks", { auth: false }).then(function (weeks) {
      state.weeks = Array.isArray(weeks) ? weeks : [];
      renderWeeks();
    }).catch(function (err) {
      state.weeks = [];
      setOptions(document.getElementById("school-week"), "Termini nisu učitani", [], true);
      Api.report(err, "Nije moguće učitati termine škole skijanja.");
    });
  }

  function loadServices() {
    return Api.get("api/services", { auth: false }).then(function (services) {
      state.services = (Array.isArray(services) ? services : []).filter(function (s) { return s.category === "private_instruction"; });
      setOptions(document.getElementById("booking-service"), state.services.length ? "Izaberite" : "Nema dostupnih usluga",
        state.services.map(function (s) { return { value: s.id, label: s.name }; }), !state.services.length);
    }).catch(function (err) {
      setOptions(document.getElementById("booking-service"), "Usluge nisu učitane", [], true);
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
  }

  function resetForm() {
    var form = document.getElementById("booking-form");
    form.reset();
    $(form).validate().resetForm();
    $(form).find(".is-invalid").removeClass("is-invalid");
    if (state.datePicker) state.datePicker.clear();
    resetInstructor();
    ["participant-phone", "school-phone"].forEach(function (id) {
      var iti = window.intlTelInputGlobals.getInstance(document.getElementById(id));
      if (iti) iti.setNumber("");
    });
    showType(null);
  }

  /* ---------- my bookings ---------- */

  function bookingCard(b) {
    var rows = [];
    var title;
    if (b.session_type === "Ski_school") {
      title = "Škola skijanja" + (b.week_label ? " · " + b.week_label : "");
      rows.push(["Polaznik", [b.first_name, b.last_name].filter(Boolean).join(" ")]);
      rows.push(["Datum rođenja", Utils.formatDate(b.date_of_birth)]);
      rows.push(["Nivo", b.ski_level]);
      rows.push(["Telefon", b.phone_number]);
      if (b.address) rows.push(["Adresa", b.address]);
      rows.push(["Vegetarijanska ishrana", String(b.is_vegetarian) === "1" ? "Da" : "Ne"]);
      if (b.allergies) rows.push(["Napomene", b.allergies]);
    } else {
      title = "Privatni čas";
      rows.push(["Instruktor", [b.instructor_name, b.instructor_surname].filter(Boolean).join(" ")]);
      rows.push(["Vrsta", b.service_name]);
      rows.push(["Datum", Utils.formatDate(b.date)]);
      var hours = parseInt(b.num_of_hours, 10) || 0;
      var startH = Utils.hourOf(b.start_time);
      rows.push(["Vrijeme", Utils.formatTime(b.start_time) + (isFinite(startH) && hours ? "–" + Utils.pad(startH + hours) + ":00" : "")]);
      rows.push(["Trajanje", hours ? Utils.hoursLabel(hours) : ""]);
    }
    return '<article class="booking-card">' +
      '<header><h3>' + esc(title) + '</h3>' +
      (b.status ? '<span class="status status-' + esc(b.status) + '">' + esc(Utils.statusLabel(b.status)) + "</span>" : "") +
      "</header><dl>" +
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
    if (!Session.hasRole("user", "admin")) { section.hidden = true; return Promise.resolve(); }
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
      var iti = window.intlTelInputGlobals.getInstance(document.getElementById("participant-phone"));
      payload.participant_first_name = $("#participant-first-name").val().trim();
      payload.participant_last_name = $("#participant-last-name").val().trim();
      payload.participant_phone = iti ? iti.getNumber() : $("#participant-phone").val().trim();
    }
    return Api.post("bookings", payload);
  }

  function submitSchool() {
    var iti = window.intlTelInputGlobals.getInstance(document.getElementById("school-phone"));
    var payload = {
      week_id: parseInt(document.getElementById("school-week").value, 10),
      first_name: $("#school-first-name").val().trim(),
      last_name: $("#school-last-name").val().trim(),
      phone_number: iti ? iti.getNumber() : $("#school-phone").val().trim(),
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
      highlight: function (el) { $(altOf(el)).addClass("is-invalid"); $(el).attr("aria-invalid", "true"); },
      unhighlight: function (el) { $(altOf(el)).removeClass("is-invalid"); $(el).removeAttr("aria-invalid"); },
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
        sessionDate: "Izaberite datum.",
        instructor: "Izaberite instruktora.",
        hours: "Izaberite trajanje.",
        week: "Izaberite sedmicu."
      }
    });

    state.datePicker = window.flatpickr(document.getElementById("booking-date"), {
      locale: window.flatpickr.l10ns.bs || "default",
      dateFormat: "Y-m-d",
      altInput: true,
      altFormat: "D, d.m.Y.",
      minDate: "today",
      maxDate: lastBookableDay(),
      disableMobile: true,
      onChange: function (dates, dateStr) {
        onDateChange(dateStr);
        $(form).validate().element("#booking-date");
      }
    });

    $(form).on("change", "input[name=sessionType]", function () {
      showType(this.value);
    });
    $("#booking-instructor-select").on("change", onInstructorChange);
    $("#start-slots").on("click", ".slot:not([disabled])", function () { selectSlot(this); });
    $("#start-slots").on("keydown", ".slot", function (e) {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      var slots = $("#start-slots .slot:not([disabled])");
      var i = slots.index(this) + (e.key === "ArrowRight" ? 1 : -1);
      if (i >= 0 && i < slots.length) { slots[i].focus(); selectSlot(slots[i]); }
      e.preventDefault();
    });

    $(form).on("submit", function (e) {
      e.preventDefault();
      var type = $("input[name=sessionType]:checked").val();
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
        resetForm();
        loadWeeks();
        loadMyBookings().then(function () {
          var s = document.getElementById("my-bookings");
          if (!s.hidden) s.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      }).catch(function (err) {
        Api.report(err, "Rezervacija nije uspjela.");
        if (err.status === 409 && type === "privateInstruction") onInstructorChange();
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
        }).catch(function (err) { Api.report(err, "Rezervaciju nije moguće otkazati."); });
      });
    });
    $(root).on("click", "[data-action=retry]", loadMyBookings);
  }

  function onReady() {
    var loggedIn = Session.isLoggedIn();
    var canBook = Session.hasRole("user", "admin");
    document.getElementById("booking-login").hidden = loggedIn;
    document.getElementById("booking-instructor").hidden = !(loggedIn && !canBook);
    document.getElementById("booking-form").hidden = !canBook;
    if (!canBook) {
      document.getElementById("my-bookings").hidden = true;
      return;
    }
    if (state.datePicker) state.datePicker.set("maxDate", lastBookableDay());
    resetForm();
    loadServices();
    loadWeeks().then(function () { showType($("input[name=sessionType]:checked").val() || null); });
    loadMyBookings();
  }

  window.Pages = window.Pages || {};
  window.Pages.booking = { onCreate: onCreate, onReady: onReady };
})();
