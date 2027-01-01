#!/usr/bin/env bash
# Pulls the newest base images of every Rebroid image, so that the next build
# uses them instead of older local copies. Each Dockerfile names its base images
# as ARG <NAME>_IMAGE=<image>; an environment variable of that name wins, as it
# does in the build.

set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

# CONTAINER_ENGINE_BIN and PODMAN_BIN are deprecated spellings.
container_engine="${CONTAINER_ENGINE:-${CONTAINER_ENGINE_BIN:-${PODMAN_BIN:-}}}"
if [[ -z "${container_engine}" ]]; then
  container_engine="$(command -v docker || command -v podman)" || {
    echo "Docker or Podman is required." >&2
    exit 1
  }
fi
platform="${PLATFORM:-linux/amd64}"

# The orchestrator builds the Google Play patch worker itself, so it is not in
# the list of images.
builds="$(node "${script_dir}/image-builds.mjs")"
dockerfiles=("${script_dir}/../apps/gapps-patcher/Dockerfile")
while IFS=$'\t' read -r _ _ dockerfile_path _; do
  dockerfiles+=("${dockerfile_path}")
done <<< "${builds}"

images=()
while IFS='=' read -r arg_name default_image; do
  image="${!arg_name:-${default_image}}"
  # Podman has no default registry for a short name unless one is configured.
  first="${image%%/*}"
  if [[ "${image}" != */* ]]; then
    image="docker.io/library/${image}"
  elif [[ "${first}" != *[.:]* && "${first}" != localhost ]]; then
    image="docker.io/${image}"
  fi
  images+=("${image}")
done < <(sed -n 's/^ARG \([A-Z_]*_IMAGE=.*\)$/\1/p' "${dockerfiles[@]}" | sort -u)

for image in "${images[@]}"; do
  echo "Pulling ${image} for ${platform}"
  "${container_engine}" pull --platform "${platform}" "${image}"
done

echo "Pulled ${#images[@]} base images"
