/*
 * Site configuration. The API base URL is the only environment-specific value.
 * On localhost the API defaults to http://localhost:8000/ (see backend/README.md);
 * during development it can be overridden with
 *   localStorage.setItem("unisport.apiBase", "http://localhost:8080/")
 * The override is ignored on any other host.
 */
(function () {
  "use strict";

  var PRODUCTION_API = "https://api.skiunisport.com/";
  var LOCAL_API = "http://localhost:8000/";

  var host = window.location.hostname;
  var isLocal = host === "localhost" || host === "127.0.0.1";
  var api = PRODUCTION_API;

  if (isLocal) {
    api = LOCAL_API;
    try {
      var override = window.localStorage.getItem("unisport.apiBase");
      if (override && /^https?:\/\/[^\s]+$/.test(override)) {
        api = override;
      }
    } catch (e) {
      /* storage unavailable: keep the default */
    }
  }

  if (api.charAt(api.length - 1) !== "/") {
    api += "/";
  }

  window.AppConfig = Object.freeze({
    API_BASE_URL: api,
    // Requests can take up to a minute while the free backend wakes up.
    REQUEST_TIMEOUT_MS: 75000,
    // Both school numbers; PHONE / PHONE_HREF stay the first one. The static pages (index.html footer,
    // tpl/contact.html, tpl/services.html, tpl/home.html, 404.html) list the same two numbers.
    PHONE: "+387 61 337 548",
    PHONE_HREF: "tel:+38761337548",
    PHONES: Object.freeze([
      Object.freeze({ label: "+387 61 337 548", href: "tel:+38761337548" }),
      Object.freeze({ label: "+387 62 714 198", href: "tel:+38762714198" })
    ]),
    BOOKING_FIRST_HOUR: 9,
    BOOKING_LAST_START_HOUR: 15,
    BOOKING_CLOSING_HOUR: 16,
    BOOKING_MAX_HOURS: 6
  });
})();
