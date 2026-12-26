#!/bin/sh
# Gera build/ComicsFree.apk sem Gradle. Requer: JDK 17+, node, aapt, dalvik-exchange, zipalign, apksigner
# Ubuntu: apt install aapt apksigner zipalign dalvik-exchange libandroid-23-java android-framework-res
set -e
cd "$(dirname "$0")"
SDK=${ANDROID_JAR:-/usr/share/java/com.android.android-23.jar}; FW=${FRAMEWORK_RES:-/usr/share/android-framework-res/framework-res.apk}
sh build-web.sh
rm -rf build/gen build/cls build/assets build/*.apk build/classes.dex; mkdir -p build/cls build/assets
cp -r build/web build/assets/web; cp LICENCAS.md build/assets/web/
S=android/src/app/comicsfree/reader
javac -nowarn --release 8 -d build/cls $S/Core.java $S/Reminders.java
mkdir -p build/gen; aapt package -f -m -J build/gen -M android/AndroidManifest.xml -S android/res -I "$FW"
javac -nowarn -source 8 -target 8 -bootclasspath $SDK -cp build/cls -d build/cls $S/MainActivity.java $S/ReminderReceiver.java build/gen/app/comicsfree/reader/R.java
(cd build && dalvik-exchange --dex --min-sdk-version=26 --output=classes.dex cls)
aapt package -f -M android/AndroidManifest.xml -S android/res -A build/assets -I "$FW" -F build/u.apk
(cd build && aapt add u.apk classes.dex >/dev/null)
zipalign -f -p 4 build/u.apk build/ComicsFree.apk
# A chave NÃO vai para o repositório. Sem ela, o APK gerado não atualiza uma instalação feita com a versão oficial.
[ -f android/debug.keystore ] || keytool -genkeypair -keystore android/debug.keystore -storepass android -keypass android -alias debug -dname "CN=Comics Free Debug" -keyalg RSA -keysize 2048 -validity 10000
apksigner sign --ks android/debug.keystore --ks-pass pass:android --min-sdk-version 26 build/ComicsFree.apk
rm -f build/u.apk build/ComicsFree.apk.idsig
echo "OK: build/ComicsFree.apk"
