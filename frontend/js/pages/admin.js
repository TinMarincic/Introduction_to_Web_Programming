/* Admin panel: bookings, ski-school weeks, services, instructors and closed days. */
(function () {
  "use strict";
  var esc = Utils.esc;

  var cache = { services: {}, instructors: {}, weeks: {} };
  var CATEGORY_LABELS = { private_instruction: "Privatni čas", ski_school: "Škola skijanja", other: "Ostalo" };
  var MAX_PHOTO = 10 * 1024 * 1024;

  function fail(err, fallback) { Api.report(err, fallback); }

  function iconButton(action, id, icon, label, variant) {
    return '<button type="button" class="btn btn-sm ' + (variant || "btn-outline-secondary") + '" data-action="' + action +
      '" data-id="' + esc(id) + '" aria-label="' + esc(label) + '" title="' + esc(label) + '"><i class="bi ' + icon + '" aria-hidden="true"></i></button>';
  }

  function timeRange(start, hours) {
    var h = Utils.hourOf(start);
    var n = parseInt(hours, 10) || 0;
    return Utils.formatTime(start) + (isFinite(h) && n ? "–" + Utils.pad(h + n) + ":00" : "");
  }

  /* ---------- private bookings ---------- */

  function loadPrivate() {
    var box = document.getElementById("private-bookings");
    box.innerHTML = UI.loading();
    return Api.get("admin/bookings/private").then(function (data) {
      var names = data && typeof data === "object" ? Object.keys(data) : [];
      var html = names.filter(function (n) { return Array.isArray(data[n]) && data[n].length; }).map(function (name) {
        var rows = data[name].map(function (b) {
          return "<tr><td>" + esc(Utils.formatDate(b.date)) + "</td><td>" + esc(timeRange(b.start_time, b.num_of_hours)) + "</td>" +
            "<td>" + esc(b.client_name) + "</td><td>" + (b.client_phone ? '<a href="tel:' + esc(String(b.client_phone).replace(/[^+\d]/g, "")) + '">' + esc(b.client_phone) + "</a>" : "–") + "</td>" +
            '<td><span class="status status-' + esc(b.status) + '">' + esc(Utils.statusLabel(b.status)) + "</span></td>" +
            '<td class="text-end">' + iconButton("delete-booking", b.booking_id, "bi-x-circle", "Otkaži rezervaciju", "btn-outline-danger") + "</td></tr>";
        }).join("");
        return '<div class="panel-section"><h3 class="h6">' + esc(name) + ' <span class="count">' + data[name].length + "</span></h3>" +
          '<div class="table-responsive"><table class="table align-middle"><thead><tr><th scope="col">Datum</th><th scope="col">Vrijeme</th><th scope="col">Klijent</th><th scope="col">Telefon</th><th scope="col">Status</th><th scope="col"><span class="visually-hidden">Akcije</span></th></tr></thead>' +
          "<tbody>" + rows + "</tbody></table></div></div>";
      }).join("");
      box.innerHTML = html || UI.empty("Nema nadolazećih privatnih časova.");
    }).catch(function (err) {
      box.innerHTML = UI.errorState(err.message || "Rezervacije nisu učitane.");
    });
  }

  /* ---------- ski school ---------- */

  function loadWeeks() {
    var body = document.getElementById("weeks-body");
    body.innerHTML = '<tr><td colspan="7">' + UI.loading() + "</td></tr>";
    return Api.get("admin/ski-school/weeks").then(function (weeks) {
      weeks = Array.isArray(weeks) ? weeks : [];
      cache.weeks = {};
      weeks.forEach(function (w) { cache.weeks[w.id] = w; });
      body.innerHTML = weeks.length ? weeks.map(function (w) {
        var active = String(w.is_active) === "1" || w.is_active === true;
        var left = w.spots_left === undefined || w.spots_left === null ? "–" : w.spots_left;
        return "<tr><td>" + esc(w.label) + "</td><td>" + esc(Utils.formatDate(w.start_date)) + "</td><td>" + esc(Utils.formatDate(w.end_date)) + "</td>" +
          "<td>" + esc(w.capacity) + "</td><td>" + esc(left) + "</td>" +
          '<td><span class="status ' + (active ? "status-confirmed" : "status-cancelled") + '">' + (active ? "Otvorena" : "Zatvorena") + "</span></td>" +
          '<td class="text-end text-nowrap">' + iconButton("edit-week", w.id, "bi-pencil", "Uredi sedmicu") + " " +
          iconButton("delete-week", w.id, "bi-trash", "Obriši sedmicu", "btn-outline-danger") + "</td></tr>";
      }).join("") : '<tr><td colspan="7">' + UI.empty("Nema sedmica. Dodajte prvu sedmicu škole skijanja.") + "</td></tr>";
    }).catch(function (err) {
      body.innerHTML = '<tr><td colspan="7">' + UI.errorState(err.message || "Sedmice nisu učitane.") + "</td></tr>";
    });
  }

  function loadSchoolBookings() {
    var box = document.getElementById("school-bookings");
    box.innerHTML = UI.loading();
    return Api.get("admin/bookings/ski-school").then(function (groups) {
      groups = Array.isArray(groups) ? groups : [];
      var html = groups.map(function (g) {
        var w = g.week || {};
        var bookings = Array.isArray(g.bookings) ? g.bookings : [];
        var head = '<h3 class="h6">' + esc(w.label || "Sedmica") + ' <span class="count">' + bookings.length +
          (w.capacity ? " / " + esc(w.capacity) : "") + "</span></h3>";
        if (!bookings.length) return '<div class="panel-section">' + head + UI.empty("Nema prijava.") + "</div>";
        var rows = bookings.map(function (b) {
          return "<tr><td>" + esc([b.child_first_name, b.child_last_name].filter(Boolean).join(" ")) + "</td>" +
            "<td>" + esc(Utils.formatDate(b.date_of_birth)) + "</td><td>" + esc(b.ski_level) + "</td>" +
            "<td>" + esc([b.user_name, b.user_surname].filter(Boolean).join(" ")) + "</td>" +
            "<td>" + (b.phone_number ? '<a href="tel:' + esc(String(b.phone_number).replace(/[^+\d]/g, "")) + '">' + esc(b.phone_number) + "</a>" : "–") + "</td>" +
            "<td>" + esc(b.address || "–") + "</td><td>" + (String(b.is_vegetarian) === "1" ? "Da" : "Ne") + "</td>" +
            "<td>" + esc(b.allergies || "–") + "</td>" +
            '<td class="text-end">' + iconButton("delete-booking", b.booking_id, "bi-x-circle", "Otkaži prijavu", "btn-outline-danger") + "</td></tr>";
        }).join("");
        return '<div class="panel-section">' + head +
          '<div class="table-responsive"><table class="table table-sm align-middle"><thead><tr><th scope="col">Polaznik</th><th scope="col">Rođen/a</th><th scope="col">Nivo</th><th scope="col">Prijavio/la</th><th scope="col">Telefon</th><th scope="col">Adresa</th><th scope="col">Veg.</th><th scope="col">Napomene</th><th scope="col"><span class="visually-hidden">Akcije</span></th></tr></thead>' +
          "<tbody>" + rows + "</tbody></table></div></div>";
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
      $("#week-active").prop("checked", String(week.is_active) === "1" || week.is_active === true);
    } else {
      $("#week-capacity").val(100);
    }
    UI.modal("weekModal").show();
  }

  /* ---------- services ---------- */

  function loadServices() {
    var body = document.getElementById("services-body");
    body.innerHTML = '<tr><td colspan="5">' + UI.loading() + "</td></tr>";
    return Api.get("api/services", { auth: false }).then(function (services) {
      services = Array.isArray(services) ? services : [];
      cache.services = {};
      services.forEach(function (s) { cache.services[s.id] = s; });
      body.innerHTML = services.length ? services.map(function (s) {
        var price = s.price === null || s.price === undefined || s.price === "" ? "Na upit" : s.price + " KM";
        return "<tr><td>" + esc(s.name) + "</td><td>" + esc(CATEGORY_LABELS[s.category] || s.category || "") + "</td>" +
          '<td class="text-muted">' + esc(s.description || "") + "</td><td class=\"text-nowrap\">" + esc(price) + "</td>" +
          '<td class="text-end text-nowrap">' + iconButton("edit-service", s.id, "bi-pencil", "Uredi uslugu") + " " +
          iconButton("delete-service", s.id, "bi-trash", "Obriši uslugu", "btn-outline-danger") + "</td></tr>";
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
      $("#service-description").val(service.description || "");
      $("#service-price").val(service.price === null || service.price === undefined ? "" : service.price);
    }
    UI.modal("serviceModal").show();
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
        var photo = Utils.safeUrl(i.image_url, "assets/img/team/default.jpg");
        return '<tr><td><img src="' + esc(photo) + '" alt="" class="avatar" width="40" height="40" loading="lazy"></td>' +
          "<td>" + esc([i.name, i.surname].filter(Boolean).join(" ")) + "</td><td>" + esc(i.licence || "–") + "</td>" +
          "<td>" + esc(i.username || "") + "</td>" +
          '<td class="text-end text-nowrap">' + iconButton("edit-instructor", i.id, "bi-pencil", "Uredi instruktora") + " " +
          iconButton("delete-instructor", i.id, "bi-trash", "Obriši instruktora", "btn-outline-danger") + "</td></tr>";
      }).join("") : '<tr><td colspan="5">' + UI.empty("Nema instruktora.") + "</td></tr>";
    }).catch(function (err) {
      body.innerHTML = '<tr><td colspan="5">' + UI.errorState(err.message || "Instruktori nisu učitani.") + "</td></tr>";
    });
  }

  function openInstructor(instructor) {
    var form = document.getElementById("instructor-form");
    form.reset();
    $(form).validate().resetForm();
    $(form).find(".is-invalid").removeClass("is-invalid");
    $("#instructor-id").val(instructor ? instructor.id : "");
    $("#instructorModalLabel").text(instructor ? "Uredi instruktora" : "Novi instruktor");
    $(form).find("[data-create-only]").prop("hidden", !!instructor).find("input").prop("disabled", !!instructor);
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
      var todayIso = Utils.isoDate(Utils.today());
      dates = dates.filter(function (d) { return String(d.date).slice(0, 10) >= todayIso; });
      list.innerHTML = dates.length ? dates.map(function (d) {
        var day = Utils.parseIsoDate(d.date);
        return '<li><span><strong>' + esc(day ? Utils.weekdayName(day, true) + " " : "") + esc(Utils.formatDate(d.date)) + "</strong>" +
          (d.reason ? ' <span class="text-muted">' + esc(d.reason) + "</span>" : "") + "</span>" +
          '<button type="button" class="btn btn-sm btn-outline-secondary" data-action="unblock" data-id="' + esc(String(d.date).slice(0, 10)) + '">Otvori</button></li>';
      }).join("") : "<li>" + UI.empty("Nema blokiranih dana.") + "</li>";
    }).catch(function (err) {
      list.innerHTML = "<li>" + UI.errorState(err.message || "Blokirani dani nisu učitani.") + "</li>";
    });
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
    $serviceForm.validate({ rules: { name: { required: true, maxlength: 255 }, price: { min: 0, digits: true } } });
    $serviceForm.on("submit", function (e) {
      e.preventDefault();
      if (!$serviceForm.valid()) return;
      var id = $("#service-id").val();
      var priceVal = $("#service-price").val();
      var payload = {
        name: $("#service-name").val().trim(),
        category: $("#service-category").val(),
        description: $("#service-description").val().trim(),
        price: priceVal === "" ? null : parseInt(priceVal, 10)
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

    var $instructorForm = $("#instructor-form");
    $instructorForm.validate({
      rules: {
        name: { required: true, maxlength: 100 },
        surname: { required: true, maxlength: 100 },
        licence: { required: true },
        username: { required: true, strictEmail: true },
        password: { required: true, minlength: 8, maxBytes: 72 }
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
      UI.confirm("Obrisati sedmicu \"" + w.label + "\"?", { confirmText: "Obriši" }).then(function (ok) {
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
      UI.confirm("Otkazati ovu rezervaciju? Polaznik će dobiti email o otkazivanju.", { confirmText: "Otkaži rezervaciju" }).then(function (ok) {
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
    $rangeForm.validate({ rules: { start: { required: true }, end: { required: true, notBefore: "#range-start" } } });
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
            UI.toast.success((res && res.message) || "Rezervacije su otkazane.");
            $rangeForm[0].reset();
            loadBlocked();
            loadPrivate();
            loadSchoolBookings();
          }).catch(function (err) { fail(err, "Otkazivanje nije uspjelo."); });
      });
    });

    $root.on("click", "[data-action=unblock]", function () {
      var date = this.getAttribute("data-id");
      UI.confirm("Ponovo otvoriti " + Utils.formatDate(date) + " za rezervacije?", { confirmText: "Otvori", danger: false }).then(function (ok) {
        if (!ok) return;
        Api.del("admin/blocked-dates/" + encodeURIComponent(date)).then(function () {
          UI.toast.success("Dan je ponovo otvoren.");
          loadBlocked();
        }).catch(function (err) { fail(err, "Dan nije moguće otvoriti."); });
      });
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
