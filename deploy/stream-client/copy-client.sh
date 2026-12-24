#!/bin/sh
# Copies the listed files of the Selkies web client, and its licence, out of a
# release archive while the app image is built.
# Usage: copy-client.sh <archive> <list> <target directory>
set -eu

archive="$1"
list="$2"
target="$3"

fail() {
  echo "$1" >&2
  exit 1
}

unpacked="$(mktemp -d)"
tar -xzf "$archive" -C "$unpacked"
web="$(find "$unpacked" -type d -path '*/dist/web' | head -n 1)"
[ -n "$web" ] || fail "The Selkies archive has no dist/web."
licence="$(find "$unpacked" -maxdepth 2 -type f -name 'LICENSE*' | head -n 1)"
[ -n "$licence" ] || fail "The Selkies archive has no licence."

files="$(sed 's/#.*//;s/[[:space:]]*$//;/^$/d' "$list")"
[ -n "$files" ] || fail "$list names no file."
for file in $files; do
  [ -f "$web/$file" ] || fail "The Selkies archive has no dist/web/$file."
  install -D -m 644 "$web/$file" "$target/$file"
done

# A script or codec the client loads without being listed would only show as a
# 404 in a browser.
unlisted="$(
  find "$web" -type f \( -name '*.js' -o -name '*.mjs' -o -name '*.wasm' \) |
    while read -r path; do
      file="${path#"$web"/}"
      if [ ! -e "$target/$file" ] && grep -rqF -- "${file##*/}" "$target"; then
        echo "$file"
      fi
    done
)"
[ -z "$unlisted" ] || fail "The Selkies client names these files, which $list does not list:
$unlisted"

install -D -m 644 "$licence" "$target/LICENSE"
