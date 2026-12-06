#!/bin/sh
# Starts Apache on the port Render (or any host) provides in $PORT.
set -eu

PORT="${PORT:-8080}"
case "$PORT" in
  ''|*[!0-9]*) echo "PORT must be a number, got: $PORT" >&2; exit 1 ;;
esac

sed -ri "s/^Listen [0-9]+$/Listen ${PORT}/" /etc/apache2/ports.conf
sed -ri "s/<VirtualHost \*:[0-9]+>/<VirtualHost *:${PORT}>/" /etc/apache2/sites-available/000-default.conf

exec apache2-foreground
