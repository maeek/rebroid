#!/bin/sh
# Builds both encoders after build-ffmpeg.sh.
#   build.sh <directory>
# They run where libva, opus, x264-libs and zlib are installed.
set -eu

apk add --no-cache opus-dev >/dev/null
export PKG_CONFIG_PATH=/usr/local/lib/pkgconfig
source=$(dirname "$0")
build() {
  program=$1
  shift
  gcc -std=gnu17 -O2 -Wall -Wextra -Werror -fstack-protector-strong -fPIE -pie -Wl,-z,relro,-z,now -s \
    -o "$output/rebroid-$program" "$source/$program.c" "$@"
}
output=$1
mkdir -p "$output"
# shellcheck disable=SC2046 # They are many flags.
build screen-encoder $(pkg-config --cflags --static --libs libavcodec libswscale libavutil) -lz
# shellcheck disable=SC2046
build sound-encoder $(pkg-config --cflags --libs opus)
