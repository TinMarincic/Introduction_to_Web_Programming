/* Home: hero carousel and gallery (admin can upload/delete media stored in object storage). */
(function () {
  "use strict";
  var esc = Utils.esc;

  // Shipped with the site; shown when the API has no gallery items or is unreachable.
  var STATIC_GALLERY = [
    { type: "video", url: "assets/img/gallery/gallery1.mp4", poster: "assets/img/gallery/gallery1-poster.jpg" },
    { type: "image", url: "assets/img/gallery/gallery2.jpg", thumb: "assets/img/gallery/gallery2-thumb.jpg" },
    { type: "image", url: "assets/img/gallery/gallery3.jpg", thumb: "assets/img/gallery/gallery3-thumb.jpg" },
    { type: "image", url: "assets/img/gallery/gallery4.jpg", thumb: "assets/img/gallery/gallery4-thumb.jpg" },
    { type: "image", url: "assets/img/gallery/gallery5.jpg", thumb: "assets/img/gallery/gallery5-thumb.jpg" },
    { type: "image", url: "assets/img/gallery/gallery6.jpg", thumb: "assets/img/gallery/gallery6-thumb.jpg" },
    { type: "video", url: "assets/img/gallery/gallery7.mp4", poster: "assets/img/gallery/gallery7-poster.jpg" },
    { type: "video", url: "assets/img/gallery/gallery8.mp4", poster: "assets/img/gallery/gallery8-poster.jpg" },
    { type: "image", url: "assets/img/gallery/gallery9.jpg", thumb: "assets/img/gallery/gallery9-thumb.jpg" },
    { type: "image", url: "assets/img/gallery/gallery10.jpg", thumb: "assets/img/gallery/gallery10-thumb.jpg" },
    { type: "image", url: "assets/img/gallery/gallery11.jpg", thumb: "assets/img/gallery/gallery11-thumb.jpg" },
    { type: "video", url: "assets/img/gallery/gallery12.mp4", poster: "assets/img/gallery/gallery12-poster.jpg" },
    { type: "image", url: "assets/img/gallery/gallery13.jpg", thumb: "assets/img/gallery/gallery13-thumb.jpg" },
    { type: "video", url: "assets/img/gallery/gallery14.mp4", poster: "assets/img/gallery/gallery14-poster.jpg" },
    { type: "image", url: "assets/img/gallery/gallery15.jpg", thumb: "assets/img/gallery/gallery15-thumb.jpg" }
  ];

  var MAX_IMAGE = 10 * 1024 * 1024;
  var MAX_VIDEO = 50 * 1024 * 1024;
  var IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
  var VIDEO_TYPES = ["video/mp4", "video/webm"];

  var lightbox = null;
  var carousel = null;
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function setupHero(root) {
    var mobile = window.matchMedia("(max-width: 768px)").matches;
    root.querySelectorAll(mobile ? "[data-desktop-only]" : "[data-mobile-only]").forEach(function (el) { el.remove(); });

    var items = root.querySelectorAll("#hero-carousel .carousel-item");
    items.forEach(function (el, i) { el.classList.toggle("active", i === 0); });

    var indicators = root.querySelector("#hero-indicators");
    indicators.innerHTML = "";
    items.forEach(function (_, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.setAttribute("data-bs-target", "#hero-carousel");
      b.setAttribute("data-bs-slide-to", String(i));
      b.setAttribute("aria-label", "Slika " + (i + 1));
      if (i === 0) { b.className = "active"; b.setAttribute("aria-current", "true"); }
      indicators.appendChild(b);
    });

    var video = root.querySelector(".hero-video");
    if (video) {
      video.play().catch(function () { /* autoplay blocked: the poster stays */ });
    }

    carousel = new window.bootstrap.Carousel(root.querySelector("#hero-carousel"), {
      interval: reduceMotion ? false : 6000,
      ride: reduceMotion ? false : "carousel",
      pause: "hover"
    });
  }

  function mediaHtml(item, isAdmin) {
    var url = Utils.safeUrl(item.url);
    if (!url) return "";
    var del = isAdmin && item.key
      ? '<button type="button" class="btn btn-danger btn-sm gallery-delete" data-key="' + esc(item.key) + '" aria-label="Obriši">' +
        '<i class="bi bi-trash" aria-hidden="true"></i></button>'
      : "";
    if (item.type === "video") {
      var poster = Utils.safeUrl(item.poster);
      return '<figure class="gallery-item">' +
        '<video class="gallery-media" controls muted playsinline preload="none"' + (poster ? ' poster="' + esc(poster) + '"' : "") + ">" +
        '<source src="' + esc(url) + '"></video>' + del + "</figure>";
    }
    var thumb = Utils.safeUrl(item.thumb) || url;
    return '<figure class="gallery-item">' +
      '<a href="' + esc(url) + '" class="glightbox" data-gallery="unisport" aria-label="Uvećaj sliku">' +
      '<img class="gallery-media" src="' + esc(thumb) + '" alt="Unisport galerija" loading="lazy" decoding="async"></a>' +
      del + "</figure>";
  }

  function render(items, isAdmin) {
    var grid = document.getElementById("gallery-grid");
    grid.innerHTML = items.map(function (it) { return mediaHtml(it, isAdmin); }).join("");
    if (lightbox) lightbox.destroy();
    lightbox = window.GLightbox({ selector: "#gallery-grid .glightbox", touchNavigation: true, loop: true });
  }

  function loadGallery() {
    var isAdmin = Session.hasRole("admin");
    document.getElementById("gallery-upload-form").hidden = !isAdmin;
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

  function onCreate(root) {
    setupHero(root);

    $(root).on("submit", "#gallery-upload-form", function (e) {
      e.preventDefault();
      var input = document.getElementById("gallery-media-input");
      if (!input.files.length) return;
      if (input.files.length > 20) { UI.toast.error("Odjednom možete otpremiti najviše 20 datoteka."); return; }
      var problem = validateFiles(input.files);
      if (problem) { UI.toast.error(problem); return; }
      var data = new FormData();
      Array.prototype.forEach.call(input.files, function (f) { data.append("media[]", f); });
      UI.busy($(this).find("[type=submit]"), Api.upload("gallery", data), "Otpremanje…").then(function (res) {
        var rejected = res && Array.isArray(res.rejected) ? res.rejected : [];
        if (rejected.length) {
          UI.toast.warning("Nije otpremljeno: " + rejected.map(function (r) { return r.name + (r.error ? " (" + r.error + ")" : ""); }).join(", "));
        }
        if (!res || !Array.isArray(res.items) || res.items.length) UI.toast.success("Galerija je ažurirana.");
        input.value = "";
        return loadGallery();
      }).catch(function (err) { Api.report(err, "Otpremanje nije uspjelo."); });
    });

    $(root).on("click", ".gallery-delete", function () {
      var key = this.getAttribute("data-key");
      UI.confirm("Obrisati ovu stavku iz galerije?", { confirmText: "Obriši" }).then(function (ok) {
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
    loadGallery();
  }

  window.Pages = window.Pages || {};
  window.Pages.home = { onCreate: onCreate, onReady: onReady };
})();
