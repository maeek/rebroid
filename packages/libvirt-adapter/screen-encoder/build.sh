#!/bin/sh
# Builds the screen encoder after build-ffmpeg.sh.
#   build.sh <output>
# It runs where x264-libs, libva and zlib are installed.
set -eu

export PKG_CONFIG_PATH=/usr/local/lib/pkgconfig
# shellcheck disable=SC2046 # They are many flags.
gcc -std=gnu17 -O2 -Wall -Wextra -Werror -fstack-protector-strong -fPIE -pie -Wl,-z,relro,-z,now -s \
  -o "$1" "$(dirname "$0")/screen-encoder.c" \
  $(pkg-config --cflags --static --libs libavcodec libswscale libavutil) -lz
