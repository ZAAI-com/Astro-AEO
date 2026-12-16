#!/bin/sh
# Exports every SVG in this folder to the PNG the README shows.
#
#   docs/assets/export-png.sh
#
# A PNG is 1920 pixels wide: 1.5 times the 1280 units of the drawing, so it stays sharp on a
# high-density screen. Headless Chrome renders it, because the drawings use the Inter font and
# Chrome can load it; a renderer without Inter would shift every line of text. The height
# comes from each drawing's viewBox. Set CHROME to use another Chrome or Chromium binary.
set -eu
DIR="$(cd "$(dirname "$0")" && pwd)"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
for svg in "$DIR"/*.svg; do
  name="$(basename "$svg" .svg)"
  height="$(sed -n 's/.*viewBox="0 0 1280 \([0-9]*\)".*/\1/p' "$svg" | head -n 1)"
  [ -n "$height" ] || { echo "$svg: no viewBox of the form \"0 0 1280 <height>\"" >&2; exit 1; }
  {
    printf '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=block"><style>html,body{margin:0;background:transparent}svg{display:block}</style>'
    cat "$svg"
  } > "$TMP/$name.html"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --default-background-color=00000000 --force-device-scale-factor=1.5 --window-size=1280,"$height" --virtual-time-budget=4000 --screenshot="$DIR/$name.png" "file://$TMP/$name.html" >/dev/null 2>&1
  echo "Wrote $name.png"
done
