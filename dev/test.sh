#!/bin/sh
# Compila o Core para o PC, sobe o servidor e roda os testes: sh dev/test.sh <arquivos> <capturas>
cd "$(dirname "$0")/.."; T=$(mktemp -d); mkdir -p "$2"
javac -nowarn -d $T/c android/src/app/comicsfree/reader/Core.java android/src/app/comicsfree/reader/Reminders.java dev/DevServer.java || exit 1
LC_ALL=C.UTF-8 java -cp $T/c DevServer 8123 build/web $T/dados & J=$!
sleep 2; node dev/e2e.mjs "$1" "$2"; R=$?; kill $J; exit $R
