#!/usr/bin/env bash
# Re-compresses the site's images and videos in place (run from anywhere; works on frontend/).
# Needs ImageMagick (convert, identify) and ffmpeg/ffprobe.
# A file is only replaced when the optimized version is smaller.
set -euo pipefail
cd "$(dirname "$0")/../frontend"

replace_if_smaller() { # $1 original, $2 candidate
  local a b
  a=$(stat -c %s "$1"); b=$(stat -c %s "$2")
  if [ "$b" -lt "$a" ]; then mv "$2" "$1"; echo "  $1: $a -> $b"; else rm -f "$2"; echo "  $1: kept ($a <= $b)"; fi
}

jpg() { # $1 file, $2 geometry (e.g. 600x900>)
  local tmp="${1%.*}.tmp.jpg"
  convert "$1" -auto-orient -resize "$2" -strip -interlace Plane -sampling-factor 4:2:0 -quality 80 "$tmp"
  replace_if_smaller "$1" "$tmp"
}

echo "Team photos (max 600x900)"
for f in assets/img/team/*.jpg; do jpg "$f" '600x900>'; done
echo "Gallery photos (max 1600 px)"
for f in assets/img/gallery/*.jpg; do jpg "$f" '1600x1600>'; done
echo "Hero photos (max 1920 px)"
for f in assets/img/hero-carousel/*.jpg; do jpg "$f" '1920x1920>'; done

echo "PNG (logo 96 px, others stripped)"
convert assets/img/nav/logo.png -resize '96x96>' -strip -define png:compression-level=9 assets/img/nav/logo.tmp.png
replace_if_smaller assets/img/nav/logo.png assets/img/nav/logo.tmp.png
for f in assets/img/booking/skier.png assets/img/footer/Vucko-removebg-preview.png; do
  convert "$f" -strip -define png:compression-level=9 "${f%.png}.tmp.png"; replace_if_smaller "$f" "${f%.png}.tmp.png"
done

has_sound() { # silent or missing audio -> false
  local mean
  ffprobe -v error -select_streams a -show_entries stream=index -of csv=p=0 "$1" | grep -q . || return 1
  mean=$(ffmpeg -hide_banner -i "$1" -af volumedetect -vn -f null - 2>&1 | sed -n 's/.*mean_volume: \(-\?[0-9.]*\) dB/\1/p')
  awk -v m="$mean" 'BEGIN { exit !(m > -60) }'
}

video() { # $1 file, $2 "keep-audio"|"no-audio"
  local tmp="${1%.mp4}.tmp.mp4" audio
  if [ "$2" = keep-audio ] && has_sound "$1"; then audio=(-c:a aac -b:a 96k); else audio=(-an); fi
  ffmpeg -hide_banner -loglevel error -y -i "$1" -vf "scale='min(1280,iw)':-2" -c:v libx264 -preset veryfast -crf 28 \
    -pix_fmt yuv420p -movflags +faststart "${audio[@]}" "$tmp"
  replace_if_smaller "$1" "$tmp"
}

poster() { # $1 video, $2 poster path
  ffmpeg -hide_banner -loglevel error -y -ss 0.5 -i "$1" -frames:v 1 -q:v 4 "$2"
}

echo "Videos"
video assets/video/homepage.mp4 no-audio      # hero background, always muted
video assets/video/skijanje.mp4 keep-audio
for f in assets/img/gallery/*.mp4; do video "$f" keep-audio; done
echo "Posters"
poster assets/video/homepage.mp4 assets/video/homepage-poster.jpg
poster assets/video/skijanje.mp4 assets/video/skijanje-poster.jpg
for f in assets/img/gallery/*.mp4; do poster "$f" "${f%.mp4}-poster.jpg"; done

echo "Gallery thumbnails (600 px, used in the grid; full size opens in the lightbox)"
for f in assets/img/gallery/gallery*.jpg; do
  case "$f" in *-thumb.jpg|*-poster.jpg) continue;; esac
  convert "$f" -auto-orient -resize '600x600>' -strip -interlace Plane -sampling-factor 4:2:0 -quality 78 "${f%.jpg}-thumb.jpg"
done
