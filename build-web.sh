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
# leitor de PDF, em arquivos separados para não pesar na abertura do app
npx esbuild web/src/pdf.ts --bundle --format=iife --target=chrome110 --minify --legal-comments=none --outfile=build/web/pdf.js --log-level=error
npx esbuild node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs --bundle --format=iife --target=chrome110 --minify --legal-comments=none --outfile=build/web/pdf.worker.js --log-level=error
mkdir -p build/web/pdf; J=node_modules/pdfjs-dist; cp -r $J/cmaps build/web/pdf/cmaps; cp -r $J/standard_fonts build/web/pdf/fonts; mkdir build/web/pdf/wasm; cp $J/wasm/openjpeg.wasm $J/wasm/jbig2.wasm $J/wasm/qcms_bg.wasm build/web/pdf/wasm/
