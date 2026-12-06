# UniSport backend: PHP + Apache (mod_php), for Render or any Docker host.
#
# Build context is this backend/ directory:  docker build -t unisport-api .
# Run locally:  docker run --env-file .env -e PORT=8080 -p 8080:8080 unisport-api
#
# PHP 8.5.13 is pinned on purpose. 8.5 is in active support until the end of
# 2027; 8.4.27/8.5.12 and older are exposed to mod_php CVE-2026-109618/109619.
# PHP 8.5.14 is planned for 17 Dec 2026: bump the tag below when it is out.

# ---------------------------------------------------------------- vendor
# Composer is pinned to a minor line so a new major/minor release cannot
# change how dependencies are resolved or installed without a review.
FROM composer:2.8 AS vendor
WORKDIR /app
COPY composer.json composer.lock ./
# Extensions are checked in the runtime image below (the composer image
# does not ship pdo_mysql/gd).
RUN composer install --no-dev --no-scripts --no-autoloader --prefer-dist \
      --no-interaction --no-progress --ignore-platform-reqs
COPY src/ src/
RUN composer dump-autoload --no-dev --optimize --classmap-authoritative

# ---------------------------------------------------------------- runtime
FROM php:8.5.13-apache-trixie

RUN set -eux; \
    savedAptMark="$(apt-mark showmanual)"; \
    apt-get update; \
    apt-get install -y --no-install-recommends libjpeg62-turbo-dev libpng-dev libwebp-dev; \
    docker-php-ext-configure gd --with-jpeg --with-webp; \
    docker-php-ext-install -j"$(nproc)" pdo_mysql gd exif; \
    apt-mark auto '.*' > /dev/null; \
    [ -z "$savedAptMark" ] || apt-mark manual $savedAptMark; \
    find /usr/local -type f -executable -exec ldd '{}' ';' \
      | awk '/=>/ { so = $(NF-1); if (index(so, "/usr/local/") == 1) { next }; gsub("^/(usr/)?", "", so); printf "*%s\n", so }' \
      | sort -u | xargs -r dpkg-query --search | awk 'sub(":$", "", $1) { print $1 }' | sort -u | xargs -r apt-mark manual; \
    apt-get purge -y --auto-remove -o APT::AutoRemove::RecommendsImportant=false; \
    rm -rf /var/lib/apt/lists/*

# PHP: production defaults plus our hardening overrides.
RUN mv "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"
COPY docker/php/zz-unisport.ini "$PHP_INI_DIR/conf.d/zz-unisport.ini"

# Apache: only public/ is served; small worker pool for a 512 MB instance.
# mod_deflate is off: it holds the response body back until PHP finishes,
# which would make clients wait for emails that are sent after the response
# (src/Http/Deferred.php). JSON responses are small; Cloudflare compresses
# the static site.
RUN a2enmod rewrite headers && a2dismod -f deflate
COPY docker/apache/000-default.conf /etc/apache2/sites-available/000-default.conf
COPY docker/apache/zz-security.conf /etc/apache2/conf-available/zz-security.conf
COPY docker/apache/zz-mpm.conf /etc/apache2/conf-available/zz-mpm.conf
RUN a2enconf zz-security zz-mpm

WORKDIR /var/www/html
COPY --chown=root:root public/ public/
COPY --chown=root:root src/ src/
COPY --chown=root:root bin/ bin/
COPY --chown=root:root database/ database/
COPY --chown=root:root composer.json composer.lock ./
COPY --from=vendor --chown=root:root /app/vendor/ vendor/
COPY docker/entrypoint.sh /usr/local/bin/unisport-entrypoint

# Fail the build if a required extension is missing.
RUN php -r 'foreach (["pdo_mysql","gd","curl","fileinfo","simplexml","json","exif","Zend OPcache"] as $e) { if (!extension_loaded($e)) { fwrite(STDERR, "missing extension $e\n"); exit(1); } }' \
 && php -r 'if (!function_exists("imagewebp") || !function_exists("imagecreatefromjpeg")) { fwrite(STDERR, "gd without jpeg/webp\n"); exit(1); }' \
 && chmod 0755 /usr/local/bin/unisport-entrypoint \
 && apache2ctl -t

ENV PORT=8080 \
    APP_ENV=production \
    TRUSTED_PROXY_HOPS=1
EXPOSE 8080
CMD ["unisport-entrypoint"]
