#!/usr/bin/env bash

set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
input_dir="${1:-${script_dir}/docker-images}"

# CONTAINER_ENGINE_BIN and PODMAN_BIN are deprecated spellings.
container_engine="${CONTAINER_ENGINE:-${CONTAINER_ENGINE_BIN:-${PODMAN_BIN:-}}}"
if [[ -z "${container_engine}" ]]; then
  container_engine="$(command -v docker || command -v podman)" || {
    echo "Docker or Podman is required." >&2
    exit 1
  }
fi

image_exists() {
  "${container_engine}" image inspect "$1" >/dev/null 2>&1
}

manifest="${input_dir}/images.txt"
if [[ ! -f "${manifest}" ]]; then
  echo "Missing ${manifest}. Export the images again with save-docker-images.sh." >&2
  exit 1
fi
# Exports made before the orchestrator, web, edge and firewall agent shared the
# app image do not match deploy/compose.yaml. An export of some images may lack
# the app image, so look for the orchestrator's own image instead.
if grep -q '/rebroid/orchestrator:' "${manifest}"; then
  echo "${manifest} is from an older Rebroid version with separate images. Export the images again with save-docker-images.sh." >&2
  exit 1
fi

while read -r archive_name image_name; do
  [[ -n "${archive_name}" ]] || continue

  archive_path="${input_dir}/${archive_name}"
  if [[ ! -f "${archive_path}" ]]; then
    echo "Missing image archive: ${archive_path}" >&2
    exit 1
  fi

  echo "Loading ${archive_path}"
  "${container_engine}" image load --input "${archive_path}"

  # Podman may drop the localhost/ registry prefix on load.
  if ! image_exists "${image_name}" && image_exists "${image_name#localhost/}"; then
    "${container_engine}" image tag "${image_name#localhost/}" "${image_name}"
  fi

  if ! image_exists "${image_name}"; then
    echo "Loaded archive does not contain expected image: ${image_name}" >&2
    exit 1
  fi
done < "${manifest}"

echo "Loaded and verified Rebroid images from ${input_dir}"
