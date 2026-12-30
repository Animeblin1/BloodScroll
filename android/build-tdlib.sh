#!/usr/bin/env bash
# Linux x86_64, Android NDK r28c. Build the upstream JSONJava target, arm64 only.
set -euo pipefail
cd "$(dirname "$0")"
out="$PWD/tdlib"
# Absolute repo root and patch path, captured before cd into the mktemp workdir.
repo="$(cd .. && pwd)"
patch="$repo/tdlib-patches/apply-account-themes.py"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
export ANDROID_NDK_ROOT="${ANDROID_HOME:?Set ANDROID_HOME}/ndk/28.2.13676358"
export PATH="$ANDROID_HOME/cmake/3.22.1/bin:$PATH"
export CMAKE_BUILD_PARALLEL_LEVEL=${JOBS:-2}
test -f "$ANDROID_NDK_ROOT/build/cmake/android.toolchain.cmake"

fetch() {
    curl -fsSL --retry 2 --max-time 180 "$1" -o source.tar.gz
    echo "$2  source.tar.gz" | sha256sum --check
    mkdir "$3"
    tar -xzf source.tar.gz --strip-components=1 -C "$3"
}

# TDLib 1.8.73. Keep the Java wrapper and its native implementation together.
td=61f2c63ee8aa0020f00d1d937b3eefb47a466767
fetch "https://codeload.github.com/tdlib/td/tar.gz/$td" \
    fcd5f5b6662615df385de420097a368845db6fbd50665c18061756dbf948bee1 td
grep '^getNewsfeed ' td/td/generate/scheme/td_api.tl
# Add the getAccountThemes method (account.getThemes) to the pinned source tree.
python3 "$patch" "$work/td"
grep '^getAccountThemes ' td/td/generate/scheme/td_api.tl
fetch https://github.com/openssl/openssl/releases/download/openssl-3.5.10/openssl-3.5.10.tar.gz \
    809c73022dfbda5dc7c6c6908cb838d59cbbace61c02f4e6b5cbf0b3c456ca03 ssl
(
    cd ssl
    export PATH="$ANDROID_NDK_ROOT/toolchains/llvm/prebuilt/linux-x86_64/bin:$PATH"
    ./Configure android-arm64 -D__ANDROID_API__=26 no-shared no-tests --prefix="$work/openssl" --libdir=lib
    make -s -j"$CMAKE_BUILD_PARALLEL_LEVEL" build_libs
    make -s install_dev
)

cmake -S td/example/android -B host -GNinja -DTD_ANDROID_JSON_JAVA=ON -DTD_GENERATE_SOURCE_FILES=ON
cmake --build host
# Release avoids the upstream RelWithDebInfo full LTO link on small runners.
cmake -S td/example/android -B arm64 -GNinja -DTD_ANDROID_JSON_JAVA=ON \
    -DCMAKE_TOOLCHAIN_FILE="$ANDROID_NDK_ROOT/build/cmake/android.toolchain.cmake" \
    -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=android-26 -DANDROID_STL=c++_static \
    -DOPENSSL_ROOT_DIR="$work/openssl" -DTD_ENABLE_PCH=ON -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_CXX_FLAGS_RELEASE='-Oz -DNDEBUG'
cmake --build arm64 --target tdjni
install -Dm644 arm64/libtdjsonjava.so "$out/libs/arm64-v8a/libtdjsonjava.so"
install -Dm644 td/example/java/org/drinkless/tdlib/JsonClient.java "$out/java/org/drinkless/tdlib/JsonClient.java"
