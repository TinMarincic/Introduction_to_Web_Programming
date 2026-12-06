#!/bin/sh
# Runs pending migrations, then starts Apache on the port Render (or any
# host) provides in $PORT.
set -eu

PORT="${PORT:-8080}"
case "$PORT" in
  ''|*[!0-9]*) echo "PORT must be a number, got: $PORT" >&2; exit 1 ;;
esac

sed -ri "s/^Listen [0-9]+$/Listen ${PORT}/" /etc/apache2/ports.conf
sed -ri "s/<VirtualHost \*:[0-9]+>/<VirtualHost *:${PORT}>/" /etc/apache2/sites-available/000-default.conf

# Apply pending database migrations before serving traffic. They are
# idempotent and a no-op when the schema is current. If one fails the
# container exits, and Render keeps the previous deploy running.
if [ "${RUN_MIGRATIONS:-1}" = "1" ]; then
  php /var/www/html/bin/migrate.php
fi

exec apache2-foreground
