#!/usr/bin/env bash
# 開発者向け。Android 35のSDKでこのディレクトリのソースをコンパイルし、試用版を署名します。
set -euo pipefail
cd "$(dirname "$0")"
tools=${BUILD_TOOLS:-"$ANDROID_HOME/build-tools/35.0.0"}
platform=${ANDROID_JAR:-"$ANDROID_HOME/platforms/android-35/android.jar"}
work=$(mktemp -d)
mkdir -p "$work/classes" "$work/dex"

# Javaのコンパイラは、指定があればEclipseのものを使います。
compiler=(javac)
if [[ -n "${ECJ_JAR:-}" ]]; then compiler=(java -jar "$ECJ_JAR"); fi
"${compiler[@]}" -source 8 -target 8 -proc:none -encoding UTF-8 \
    -bootclasspath "$platform:$tools/core-lambda-stubs.jar" -d "$work/classes" src/*.java
(cd "$work/classes" && zip -q -r "$work/classes.jar" .)

# 端末で実行するための形式に変換し、アイコンと権限の設定をまとめます。
"$tools/d8" --min-api 34 --lib "$platform" --output "$work/dex" "$work/classes.jar"
"$tools/aapt2" compile --dir res -o "$work/images.zip"
"$tools/aapt2" link -I "$platform" --manifest AndroidManifest.xml -o "$work/app.apk" "$work/images.zip"
(cd "$work/dex" && zip -q "$work/app.apk" classes.dex)
"$tools/zipalign" -f 4 "$work/app.apk" "$work/aligned.apk"

# 署名用の鍵とパスワードは公開ファイルに含めず、保管場所だけを環境変数で指定します。
"$tools/apksigner" sign --ks "$STEP_KEYSTORE" --ks-pass "file:$STEP_PASS_FILE" \
    --v4-signing-enabled false --out "$work/step-sync.apk" "$work/aligned.apk"
"$tools/apksigner" verify --verbose --print-certs "$work/step-sync.apk"
cp "$work/step-sync.apk" ../public/step-sync.apk
sha256sum ../public/step-sync.apk
