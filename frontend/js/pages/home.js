/* Home: hero carousel, services and newest reviews, contact strip and gallery (admin can upload/delete media stored in object storage). */
(function () {
  "use strict";
  var esc = Utils.esc;
  var t = I18n.t;

  // Shipped with the site; shown when the API has no gallery items or is unreachable.
  var STATIC_GALLERY = [
    { type: "video", url: "/assets/img/gallery/gallery1.mp4", poster: "/assets/img/gallery/gallery1-poster.jpg" },
    { type: "image", url: "/assets/img/gallery/gallery2.jpg", thumb: "/assets/img/gallery/gallery2-thumb.jpg" },
    { type: "image", url: "/assets/img/gallery/gallery3.jpg", thumb: "/assets/img/gallery/gallery3-thumb.jpg" },
    { type: "image", url: "/assets/img/gallery/gallery4.jpg", thumb: "/assets/img/gallery/gallery4-thumb.jpg" },
    { type: "image", url: "/assets/img/gallery/gallery5.jpg", thumb: "/assets/img/gallery/gallery5-thumb.jpg" },
    { type: "image", url: "/assets/img/gallery/gallery6.jpg", thumb: "/assets/img/gallery/gallery6-thumb.jpg" },
    { type: "video", url: "/assets/img/gallery/gallery7.mp4", poster: "/assets/img/gallery/gallery7-poster.jpg" },
    { type: "video", url: "/assets/img/gallery/gallery8.mp4", poster: "/assets/img/gallery/gallery8-poster.jpg" },
    { type: "image", url: "/assets/img/gallery/gallery9.jpg", thumb: "/assets/img/gallery/gallery9-thumb.jpg" },
    { type: "image", url: "/assets/img/gallery/gallery10.jpg", thumb: "/assets/img/gallery/gallery10-thumb.jpg" },
    { type: "image", url: "/assets/img/gallery/gallery11.jpg", thumb: "/assets/img/gallery/gallery11-thumb.jpg" },
    { type: "video", url: "/assets/img/gallery/gallery12.mp4", poster: "/assets/img/gallery/gallery12-poster.jpg" },
    { type: "image", url: "/assets/img/gallery/gallery13.jpg", thumb: "/assets/img/gallery/gallery13-thumb.jpg" },
    { type: "video", url: "/assets/img/gallery/gallery14.mp4", poster: "/assets/img/gallery/gallery14-poster.jpg" },
    { type: "image", url: "/assets/img/gallery/gallery15.jpg", thumb: "/assets/img/gallery/gallery15-thumb.jpg" }
  ];

  var MAX_IMAGE = 10 * 1024 * 1024;
  var MAX_VIDEO = 50 * 1024 * 1024;
  var IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
  var VIDEO_TYPES = ["video/mp4", "video/webm"];

  var lightbox = null;
  var carousel = null;
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /*
   * The hero's first slide has a desktop variant (photo) and a mobile variant (video with poster).
   * Their media only carry data-src / data-poster in the template, so the variant that is removed
   * here is never downloaded; the kept one gets its real src now.
   */
  function setupHero(root) {
    var mobile = window.matchMedia("(max-width: 768px)").matches;
    root.querySelectorAll(mobile ? "[data-desktop-only]" : "[data-mobile-only]").forEach(function (el) { el.remove(); });
    root.querySelectorAll("#hero-carousel [data-src]").forEach(function (el) {
      el.setAttribute("src", el.getAttribute("data-src"));
      el.removeAttribute("data-src");
    });
    root.querySelectorAll("#hero-carousel [data-poster]").forEach(function (el) {
      el.setAttribute("poster", el.getAttribute("data-poster"));
      el.removeAttribute("data-poster");
    });

    var items = root.querySelectorAll("#hero-carousel .carousel-item");
    items.forEach(function (el, i) { el.classList.toggle("active", i === 0); });

    var indicators = root.querySelector("#hero-indicators");
    indicators.innerHTML = "";
    items.forEach(function (_, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.setAttribute("data-bs-target", "#hero-carousel");
      b.setAttribute("data-bs-slide-to", String(i));
      b.setAttribute("aria-label", t("Slika {n}", { n: i + 1 }));
      if (i === 0) { b.className = "active"; b.setAttribute("aria-current", "true"); }
      indicators.appendChild(b);
    });

    // With "reduce motion" the video does not play by itself: its poster stays as a still image.
    var video = root.querySelector(".hero-video");
    if (video && !reduceMotion) {
      video.setAttribute("autoplay", "");
      var played = video.play();
      if (played && played.catch) played.catch(function () { /* autoplay blocked: the poster stays */ });
    }

    carousel = new window.bootstrap.Carousel(root.querySelector("#hero-carousel"), {
      interval: reduceMotion ? false : 6000,
      ride: reduceMotion ? false : "carousel",
      pause: "hover"
    });
  }

  /*
   * Photos are links with a lazy-loaded thumbnail that open the lightbox. Videos play in their tile,
   * muted and in a loop, while the tile is on screen (see watchVideos); they are not links.
   */
  function tileHtml(item, index, count, isAdmin) {
    var isVideo = item.type === "video";
    var del = isAdmin && item.key
      ? '<button type="button" class="btn btn-light btn-sm gallery-delete" data-key="' + esc(item.key) + '" aria-label="' +
        (isVideo ? "Obriši video " : "Obriši fotografiju ") + (item.number) + '">' +
        '<i class="bi bi-trash" aria-hidden="true"></i></button>'
      : "";
    if (isVideo) {
      return '<figure class="gallery-item is-video">' +
        '<video class="gallery-media gallery-video" muted loop playsinline preload="none" data-src="' + esc(item.safeUrl) + '"' +
        (item.safePoster ? ' poster="' + esc(item.safePoster) + '"' : "") +
        ' aria-label="' + esc(t("Video {n}", { n: item.number })) + '"></video>' + del + "</figure>";
    }
    var still = item.safeThumb || item.safeUrl;
    var label = t("Uvećaj fotografiju {n} od {count}", { n: item.number, count: count });
    return '<figure class="gallery-item">' +
      '<a href="' + esc(item.safeUrl) + '" class="gallery-open" data-index="' + index + '" aria-label="' + esc(label) + '">' +
      '<img class="gallery-media" src="' + esc(still) + '" alt="' + esc(t("Škola skijanja Unisport na Bjelašnici – fotografija {n}", { n: item.number })) +
      '" loading="lazy" decoding="async">' +
      "</a>" + del + "</figure>";
  }

  /*
   * A tile's video gets its file and plays only while the tile is on screen, so a phone never
   * downloads or decodes clips the visitor has not scrolled to. With reduced motion or data saver,
   * or when the browser refuses to autoplay (e.g. Low Power Mode), the clip shows its controls instead.
   */
  var videoWatcher = null;
  var saveData = !!(navigator.connection && navigator.connection.saveData);

  function startVideo(v) {
    if (!v.getAttribute("src")) v.src = v.getAttribute("data-src");
    if (reduceMotion || saveData) { v.controls = true; return; }
    v.muted = true;
    var p = v.play();
    if (p && p.catch) p.catch(function () { v.controls = true; });
  }

  function watchVideos(grid) {
    if (videoWatcher) videoWatcher.disconnect();
    var videos = grid.querySelectorAll("video.gallery-video");
    if (!videos.length) return;
    if (!("IntersectionObserver" in window)) { videos.forEach(startVideo); return; }
    videoWatcher = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) startVideo(entry.target);
        else if (!entry.target.paused) entry.target.pause();
      });
    }, { threshold: 0.25 });
    videos.forEach(function (v) { videoWatcher.observe(v); });
  }

  function render(items, isAdmin) {
    var grid = document.getElementById("gallery-grid");
    var usable = items.map(function (it) {
      return {
        type: it.type === "video" ? "video" : "image",
        key: it.key,
        safeUrl: Utils.safeUrl(it.url),
        safeThumb: Utils.safeUrl(it.thumb),
        safePoster: Utils.safeUrl(it.poster)
      };
    }).filter(function (it) { return !!it.safeUrl; });

    // Photos and videos are numbered separately; only photos are in the lightbox.
    var photos = usable.filter(function (it) { return it.type === "image"; });
    var photoIndex = 0;
    var videoNumber = 0;
    grid.innerHTML = usable.map(function (it) {
      if (it.type === "video") { it.number = ++videoNumber; return tileHtml(it, -1, 0, isAdmin); }
      it.number = photoIndex + 1;
      return tileHtml(it, photoIndex++, photos.length, isAdmin);
    }).join("");
    watchVideos(grid);

    if (lightbox) lightbox.destroy();
    lightbox = photos.length ? window.GLightbox({
      elements: photos.map(function (it) { return { href: it.safeUrl, type: "image" }; }),
      touchNavigation: true,
      loop: true
    }) : null;
  }

  function loadGallery() {
    var isAdmin = Session.hasRole("admin");
    var grid = document.getElementById("gallery-grid");
    document.getElementById("gallery-upload-form").hidden = !isAdmin;
    if (!grid.children.length) grid.innerHTML = '<div class="gallery-loading">' + UI.loading(t("Učitavanje galerije…")) + "</div>";
    return Api.get("gallery", { auth: false }).then(function (items) {
      if (Array.isArray(items) && items.length) {
        render(items.filter(function (i) { return i && (i.type === "image" || i.type === "video"); }), isAdmin);
      } else {
        render(STATIC_GALLERY, false);
      }
    }).catch(function () {
      render(STATIC_GALLERY, false);
    });
  }

  /*
   * Short blocks between the hero and the gallery: one card per kind of service (with the lowest
   * price from the API) and the newest reviews. A block stays hidden while loading, when the API
   * has nothing to show and when it fails: the full pages (#services, #reviews) still explain those states.
   */
  var SERVICE_KINDS = [
    { category: "ski_school", eyebrow: t("Svakog januara"), title: t("Škola skijanja"), unit: t("sedmica"), link: "#booking/type=skiSchool" },
    { category: "private_instruction", eyebrow: t("Cijela sezona"), title: t("Individualni časovi"), unit: t("sat"), link: "#booking/type=privateInstruction" }
  ];
  var LEVEL_LABELS = { "početnik": t("početnike"), napredni: t("napredne") };
  var HOME_REVIEWS = 3;

  function priceOf(s) {
    if (s.price === null || s.price === undefined || s.price === "") return null;
    var p = Number(s.price);
    return isFinite(p) ? p : null;
  }

  function serviceCard(kind, services) {
    var prices = services.map(priceOf).filter(function (p) { return p !== null; });
    var min = prices.length ? Math.min.apply(null, prices) : null;
    var from = prices.some(function (p) { return p !== min; });
    var price = min === null
      ? '<p class="price price-request">' + esc(t("Cijena na upit")) + "</p>"
      : '<p class="price">' + (from ? '<span class="unit">' + esc(t("od")) + " </span>" : "") + '<span class="amount">' + esc(min) +
        '</span> <span class="currency">KM</span><span class="unit"> / ' + esc(kind.unit) + "</span></p>";
    var details;
    if (kind.category === "ski_school") {
      var levels = [];
      services.forEach(function (s) {
        var l = LEVEL_LABELS[s.ski_level];
        if (l && levels.indexOf(l) === -1) levels.push(l);
      });
      details = levels.length ? esc(t("Za {levels}.", { levels: levels.join(t(" i ")) })) : "";
    } else {
      details = services.filter(function (s) { return String(s.name || "").trim(); })
        .map(function (s) { return I18n.contentHtml(String(s.name).trim()); }).join(" · ");
    }
    return '<article class="pricing-item">' +
      '<span class="pricing-level">' + esc(kind.eyebrow) + "</span>" +
      "<h3>" + esc(kind.title) + "</h3>" + price +
      (details ? '<p class="desc">' + details + "</p>" : "") +
      '<a href="' + esc(kind.link) + '" class="btn btn-outline-primary">' + esc(t("Rezervišite")) + "</a>" +
      "</article>";
  }

  function loadHomeServices() {
    var block = document.getElementById("home-services");
    var box = document.getElementById("home-services-cards");
    return Api.get("api/services", { auth: false }).then(function (services) {
      var list = Array.isArray(services) ? services.filter(Boolean) : [];
      var html = SERVICE_KINDS.map(function (kind) {
        var ofKind = list.filter(function (s) { return s.category === kind.category; });
        return ofKind.length ? serviceCard(kind, ofKind) : "";
      }).join("");
      box.innerHTML = html;
      block.hidden = !html;
    }).catch(function () {
      block.hidden = true;
    });
  }

  function loadHomeReviews() {
    var block = document.getElementById("home-reviews");
    var box = document.getElementById("home-reviews-list");
    var R = window.Pages.reviews;
    return Api.get("reviews", { auth: false }).then(function (reviews) {
      var list = (Array.isArray(reviews) ? reviews.filter(Boolean) : []).sort(R.newestFirst);
      // Reviews with a comment first, newest first within each group.
      var withNote = list.filter(function (r) { return String(r.note || "").trim(); });
      var shown = withNote.concat(list.filter(function (r) { return withNote.indexOf(r) === -1; })).slice(0, HOME_REVIEWS);
      box.innerHTML = shown.map(function (r) { return R.card(r, false, "h3"); }).join("");
      block.hidden = !shown.length;
    }).catch(function () {
      block.hidden = true;
    });
  }

  function validateFiles(files) {
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var isImage = IMAGE_TYPES.indexOf(f.type) !== -1;
      var isVideo = VIDEO_TYPES.indexOf(f.type) !== -1;
      if (!isImage && !isVideo) return "Datoteka \"" + f.name + "\" nije podržana.";
      if (isImage && f.size > MAX_IMAGE) return "Slika \"" + f.name + "\" je veća od 10 MB.";
      if (isVideo && f.size > MAX_VIDEO) return "Video \"" + f.name + "\" je veći od 50 MB.";
    }
    return null;
  }

  /*
   * One file per request, one after the other: each request stays far below the server's body
   * limit and the request timeout, and every file gets its own result. The status line under the
   * form shows which file is being sent, then which ones failed and why.
   */
  function uploadFiles(files, button, input) {
    var status = document.getElementById("gallery-upload-status");
    var failed = [];
    var stored = 0;
    function show(html) { status.innerHTML = html; status.hidden = false; }
    var chain = files.reduce(function (previous, file, i) {
      return previous.then(function () {
        show(esc("Otpremanje " + (i + 1) + " od " + files.length + ": " + file.name + "…"));
        var data = new FormData();
        data.append("media", file);
        return Api.upload("gallery", data).then(function (res) {
          var rejected = res && Array.isArray(res.rejected) ? res.rejected : [];
          if (rejected.length) failed.push({ name: file.name, error: rejected[0].error });
          else stored++;
        }, function (err) {
          if (err.handled) throw err; // the session expired: stop here
          failed.push({ name: file.name, error: err.message });
        });
      });
    }, Promise.resolve());
    return UI.busy(button, chain, "Otpremanje…").then(function () {
      var summary = "Otpremljeno " + stored + " od " + files.length + ".";
      if (failed.length) {
        show(esc(summary) + '<ul class="upload-failed">' + failed.map(function (f) {
          return "<li>" + esc(f.name) + ": " + esc(f.error || "Otpremanje nije uspjelo.") + "</li>";
        }).join("") + "</ul>");
        UI.toast.warning(failed.length === files.length ? "Otpremanje nije uspjelo." : "Neke datoteke nisu otpremljene.");
      } else {
        show(esc(summary));
      }
      if (stored) UI.toast.success("Galerija je ažurirana.");
      input.value = "";
      window.updateFilePick(input);
      return stored ? loadGallery() : null;
    }).catch(function (err) {
      status.hidden = true;
      Api.report(err, "Otpremanje nije uspjelo.");
    });
  }

  function onCreate(root) {
    setupHero(root);

    $(root).on("submit", "#gallery-upload-form", function (e) {
      e.preventDefault();
      var input = document.getElementById("gallery-media-input");
      if (!input.files.length) { UI.toast.error("Izaberite slike ili video za otpremanje."); return; }
      if (input.files.length > 20) { UI.toast.error("Odjednom možete otpremiti najviše 20 datoteka."); return; }
      var problem = validateFiles(input.files);
      if (problem) { UI.toast.error(problem); return; }
      uploadFiles(Array.prototype.slice.call(input.files), $(this).find("[type=submit]"), input);
    });

    $(root).on("click", ".gallery-open", function (e) {
      e.preventDefault();
      if (lightbox) lightbox.openAt(parseInt(this.getAttribute("data-index"), 10) || 0);
    });

    $(root).on("click", ".gallery-delete", function () {
      var key = this.getAttribute("data-key");
      // The dialog shows the picture being deleted, or its file name when there is no picture.
      var tile = this.closest(".gallery-item");
      var isVideo = !!tile && tile.classList.contains("is-video");
      var media = tile && tile.querySelector(".gallery-media");
      var still = media && (isVideo ? media.getAttribute("poster") : media.getAttribute("src"));
      var name = String(key || "").split("/").pop();
      var message = still
        ? (isVideo ? "Obrisati ovaj video iz galerije?" : "Obrisati ovu fotografiju iz galerije?")
        : "Obrisati " + (isVideo ? "video" : "fotografiju") + " „" + name + "” iz galerije?";
      UI.confirm(message, { confirmText: "Obriši", image: still || "" }).then(function (ok) {
        if (!ok) return;
        Api.del("gallery", { key: key }).then(function () {
          UI.toast.success("Stavka je obrisana.");
          return loadGallery();
        }).catch(function (err) { Api.report(err, "Brisanje nije uspjelo."); });
      });
    });
  }

  function onReady() {
    if (carousel && !reduceMotion) carousel.cycle();
    loadHomeServices();
    loadHomeReviews();
    loadGallery();
  }

  window.Pages = window.Pages || {};
  window.Pages.home = { onCreate: onCreate, onReady: onReady };
})();
