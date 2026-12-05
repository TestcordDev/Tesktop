#!/usr/bin/env bash
# Rebuild the bundled ARM64 addon from its complete, unmodified npm sources.
# Requires zig, Node N-API headers, and ARM64 X11 development libraries/headers.
# ARM64_SYSROOT points at the extracted target packages; no host files are changed.
set -eu
: "${ARM64_SYSROOT:?Set ARM64_SYSROOT to an ARM64 X11 development sysroot}"
cd "$(dirname "$0")/../.."
work=$(mktemp -d "${TMPDIR:?}/tesktop-uiohook.XXXXXX")
trap 'rm -rf "$work"' EXIT
tar -xzf build/uiohook-napi-linux-arm64-source.tar.gz -C "$work"
src="$work/uiohook-napi-1.5.5"
for source in "$src"/src/lib/*.c "$src"/libuiohook/src/logger.c "$src"/libuiohook/src/x11/*.c; do
    zig cc -target aarch64-linux-gnu.2.28 -O2 -fPIC -std=c99 -pthread \
        -D_GNU_SOURCE -DNAPI_VERSION=8 -DNODE_GYP_MODULE_NAME=uiohook_napi \
        -DUSE_XRANDR -DUSE_EVDEV -DUSE_XT \
        -I"${NODE_HEADERS:-/usr/include/node}" -I"$src/src/lib" -I"$src/libuiohook/include" \
        -I"$src/libuiohook/src" -I"$src/libuiohook/src/x11" -I"$ARM64_SYSROOT/usr/include" \
        -c "$source" -o "$work/$(basename "$source" .c).o"
done
zig cc -target aarch64-linux-gnu.2.28 -shared -Wl,--allow-shlib-undefined \
    -Wl,-rpath-link,"$ARM64_SYSROOT/usr/lib/aarch64-linux-gnu" "$work"/*.o \
    -L"$ARM64_SYSROOT/usr/lib/aarch64-linux-gnu" -lX11 -lXrandr -lXtst -lpthread -lXt \
    -o build/uiohook-napi-linux-arm64.node
