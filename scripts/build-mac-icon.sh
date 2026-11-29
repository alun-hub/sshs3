#!/bin/sh
# Renders build/mac/icon.svg to build/mac/icon.icns (macOS only: sips and iconutil ship with it).
# Run again after changing the SVG; the .icns is committed so a build needs neither tool.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
set_dir="$tmp/icon.iconset"
mkdir "$set_dir"
sips -s format png build/mac/icon.svg --out "$tmp/icon-1024.png" >/dev/null
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" "$tmp/icon-1024.png" --out "$set_dir/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  sips -z "$double" "$double" "$tmp/icon-1024.png" --out "$set_dir/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns -o build/mac/icon.icns "$set_dir"
cp "$tmp/icon-1024.png" build/mac/icon.png
echo "wrote build/mac/icon.icns and build/mac/icon.png"
