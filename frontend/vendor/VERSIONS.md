# Self-hosted vendor libraries

All files were copied from the npm registry packages below (dist builds, unmodified except that
`sourceMappingURL` comments were removed because the source maps are not shipped).
Nothing is loaded from a CDN.

| Library | Version | Files |
|---|---|---|
| jquery | 3.8.0 | jquery/jquery.min.js |
| jquery-validation | 1.22.1 | jquery-validation/jquery.validate.min.js |
| bootstrap | 5.3.9 | bootstrap/css/bootstrap.min.css, bootstrap/js/bootstrap.bundle.min.js (includes Popper) |
| bootstrap-icons | 1.13.2 | bootstrap-icons/bootstrap-icons.min.css, bootstrap-icons/fonts/* |
| toastr | 2.1.4 | toastr/toastr.min.css, toastr/toastr.min.js |
| flatpickr | 4.6.13 | flatpickr/flatpickr.min.css, flatpickr/flatpickr.min.js, flatpickr/bs.js (Bosnian locale) |
| intl-tel-input | 17.0.21 | intl-tel-input/css, img, js (intlTelInput.min.js and utils.js from the same release) |
| @fontsource/roboto | 5.3.1 | fonts/roboto/*.woff2 (latin + latin-ext, weights 300/400/500/700), declared in css/fonts.css |
| aos | 2.3.4 | aos/aos.css, aos/aos.js |
| glightbox | 3.3.1 | glightbox/glightbox.min.css, glightbox/glightbox.min.js |

To update one: `npm install <pkg>@<version>` in a scratch folder, copy the same dist files over,
strip the `sourceMappingURL` comment, update this table, and run the frontend tests.
