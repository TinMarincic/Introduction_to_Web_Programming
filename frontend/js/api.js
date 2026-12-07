/*
 * JSON API client (fetch). Every call returns a Promise.
 *   Api.get("instructors")
 *   Api.post("auth/login", { username, password }, { auth: false })
 *   Api.upload("gallery", formData)
 * Rejections are ApiError objects with a user-facing `message` (Bosnian, or English on English pages:
 * the API's Bosnian messages are translated with I18n.apiMessage, see js/utils.js).
 * An expired session (401 on a request that carried a token) is handled here once:
 * the session is cleared and the visitor is sent to the sign-in page.
 */
(function () {
  "use strict";

  var t = I18n.t;

  function ApiError(status, message, data, extra) {
    this.name = "ApiError";
    this.status = status;
    this.message = message;
    this.data = data || null;
    this.code = data && data.code ? data.code : null;
    this.handled = false;
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) this[k] = extra[k];
      }
    }
  }
  ApiError.prototype = Object.create(Error.prototype);
  ApiError.prototype.constructor = ApiError;

  function retryMinutes(header) {
    var seconds = parseInt(header, 10);
    if (!isFinite(seconds) || seconds <= 0) return null;
    return Math.max(1, Math.ceil(seconds / 60));
  }

  function defaultMessage(status, retryAfter) {
    if (status === 0) return t("Server trenutno nije dostupan. Pokušajte ponovo za minutu.");
    if (status === 401) return t("Morate biti prijavljeni.");
    if (status === 403) return t("Nemate dozvolu za ovu radnju.");
    if (status === 404) return t("Traženi podatak nije pronađen.");
    if (status === 409) return t("Zahtjev je u sukobu s postojećim podacima.");
    if (status === 413) return t("Datoteka je prevelika.");
    if (status === 429) {
      var min = retryMinutes(retryAfter);
      if (min && min > 90) {
        // Daily limits (bookings, cancellations, registrations) wait for hours, not minutes.
        var hours = Math.ceil(min / 60);
        return t("Previše pokušaja. Pokušajte ponovo za {n} {unit}.", { n: hours, unit: Utils.plural(hours, "sat", "sata", "sati") });
      }
      return min ? t("Previše pokušaja. Pokušajte ponovo za {n} {unit}.", { n: min, unit: Utils.plural(min, "minutu", "minute", "minuta") })
        : t("Previše pokušaja. Pokušajte ponovo malo kasnije.");
    }
    // No "Pokušajte ponovo." here: on the pages the "Učitaj ponovo" button follows this sentence.
    if (status >= 500) return t("Došlo je do greške na serveru.");
    return t("Zahtjev nije uspio.");
  }

  // Bosnian fallbacks for error codes whose response has no message of its own.
  var CODE_MESSAGES = {
    too_many_bookings: t("Već imate najveći dozvoljeni broj aktivnih rezervacija. Za dodatne termine nas kontaktirajte."),
    too_many_signups: t("Za ovu sedmicu ste prijavili najveći dozvoljeni broj polaznika. Za dodatne prijave nas kontaktirajte.")
  };

  var expiredNotified = false;

  function handleExpiredSession() {
    if (expiredNotified) return;
    expiredNotified = true;
    // Ends the session and reloads on the sign-in page (see app.js), so nothing the previous
    // session rendered stays in the page; the visitor returns to this view after signing in.
    Session.clear({
      view: "sign_in",
      message: t("Vaša sesija je istekla. Prijavite se ponovo."),
      level: "warning",
      returnTo: window.Router ? window.Router.currentTarget() : null
    });
  }

  function request(method, path, body, options) {
    options = options || {};
    var useAuth = options.auth !== false;
    var token = useAuth ? Session.token() : null;
    var headers = { Accept: "application/json" };
    var payload;

    if (body instanceof FormData) {
      payload = body;
    } else if (body !== undefined && body !== null) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    if (token) headers.Authorization = "Bearer " + token;

    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, AppConfig.REQUEST_TIMEOUT_MS) : null;

    return fetch(AppConfig.API_BASE_URL + String(path).replace(/^\//, ""), {
      method: method,
      headers: headers,
      body: payload,
      mode: "cors",
      credentials: "omit",
      cache: "no-store",
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      var type = res.headers.get("Content-Type") || "";
      var parse = type.indexOf("application/json") !== -1 ? res.json().catch(function () { return null; }) : res.text().then(function () { return null; });
      return parse.then(function (data) {
        if (res.ok) return data;
        var retryAfter = res.headers.get("Retry-After");
        var code = data && typeof data.code === "string" ? data.code : "";
        var message = (data && typeof data.error === "string" && data.error && I18n.apiMessage(data.error, code)) ||
          (Object.prototype.hasOwnProperty.call(CODE_MESSAGES, code) && CODE_MESSAGES[code]) || defaultMessage(res.status, retryAfter);
        if (res.status === 429 && retryMinutes(retryAfter)) message = defaultMessage(429, retryAfter);
        var err = new ApiError(res.status, message, data, { retryAfter: retryAfter });
        // Only a 401 for the token that is still stored ends the session: a slow request sent
        // with an older token must not log out someone who has signed in again since.
        if (res.status === 401 && token) {
          err.handled = true;
          if (Session.token() === token) handleExpiredSession();
        }
        throw err;
      });
    }, function () {
      if (timer) clearTimeout(timer);
      throw new ApiError(0, defaultMessage(0), null);
    });
  }

  /* Shows the error as a toast unless it was already handled (expired session). */
  function report(err, fallback) {
    if (err && err.handled) return;
    UI.toast.error((err && err.message) || fallback || t("Zahtjev nije uspio."));
  }

  window.ApiError = ApiError;
  window.Api = {
    get: function (path, options) { return request("GET", path, null, options); },
    post: function (path, body, options) { return request("POST", path, body || {}, options); },
    put: function (path, body, options) { return request("PUT", path, body || {}, options); },
    del: function (path, body, options) { return request("DELETE", path, body, options); },
    upload: function (path, formData, options) { return request("POST", path, formData, options); },
    report: report
  };
})();
