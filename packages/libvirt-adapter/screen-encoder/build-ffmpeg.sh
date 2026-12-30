#!/bin/sh
# Builds the few parts of FFmpeg that the screen encoder uses, in an Alpine build stage.
#   build-ffmpeg.sh <ffmpeg.tar.xz>
# FFmpeg with x264 is under the GPL, version 2 or later.
set -eu

apk add --no-cache gcc libva-dev linux-headers make musl-dev nasm pkgconf x264-dev xz zlib-dev

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
tar -xJf "$1" -C "$work" --strip-components=1
cd "$work"
./configure \
  --disable-everything --disable-autodetect --disable-programs --disable-doc --disable-network \
  --disable-avdevice --disable-avfilter --disable-avformat --disable-swresample \
  --enable-gpl --enable-libx264 --enable-vaapi \
  --enable-encoder=libx264 --enable-encoder=h264_vaapi
make -s -j"$(nproc)"
make -s install >/dev/null
