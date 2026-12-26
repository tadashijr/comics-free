#!/bin/sh
# Empacota a interface em web/ -> build/web
set -e
cd "$(dirname "$0")"
rm -rf build/web; mkdir -p build/web
npx esbuild web/src/main.ts --bundle --format=iife --target=chrome110 --minify --legal-comments=none --outfile=build/web/app.js --log-level=warning
npx esbuild web/src/rar.worker.ts --bundle --format=iife --target=chrome110 --minify --outfile=build/web/rar.worker.js --log-level=warning
cp web/index.html web/app.css node_modules/node-unrar-js/esm/js/unrar.wasm build/web/
mkdir -p build/web/fonts; V=node_modules/@fontsource-variable
for p in literata:literata merriweather:merriweather lora:lora bitter:bitter inter:inter atkinson-hyperlegible-next:atkinson jetbrains-mono:jetbrains; do
  for s in normal italic; do cp $V/${p%%:*}/files/${p%%:*}-latin-wght-$s.woff2 build/web/fonts/${p#*:}-$s.woff2; done
done
for w in 400 700; do for s in normal italic; do cp node_modules/@fontsource/opendyslexic/files/opendyslexic-latin-$w-$s.woff2 build/web/fonts/opendyslexic-$w-$s.woff2; done; done
