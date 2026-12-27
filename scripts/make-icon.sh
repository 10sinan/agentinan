#!/bin/sh
# Builds the app icon from build/icon.svg: build/icon.png (packages) and renderer/icon.png (window).
# Drawn at four times the size and scaled down, for smooth edges. Needs ImageMagick 7 (`magick`).
#   sh scripts/make-icon.sh
set -eu
cd "$(dirname "$0")/.."
magick -background none -density 384 build/icon.svg -resize 512x512 -strip PNG32:build/icon.png
cp build/icon.png renderer/icon.png
echo "build/icon.png, renderer/icon.png"
