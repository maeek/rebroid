#!/usr/bin/env bash
# Usage: save-docker-images.sh [IMAGE...] [FOLDER]
# Builds and saves every image, or only the named ones, for example
#   save-docker-images.sh rebroid host-agent
# A name is an image of docker-bake.hcl or a service of compose.yaml. An
# argument with a slash is the folder to save to, such as ./images.

set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
output_dir=""
names=()
for arg in "$@"; do
  if [[ "${arg}" != */* ]]; then
    names+=("${arg}")
  elif [[ -z "${output_dir}" ]]; then
    output_dir="${arg}"
  else
    echo "Give only one folder: ${output_dir} or ${arg}." >&2
    exit 1
  fi
done
output_dir="${output_dir:-${script_dir}/docker-images}"

# CONTAINER_ENGINE_BIN and PODMAN_BIN are deprecated spellings.
container_engine="${CONTAINER_ENGINE:-${CONTAINER_ENGINE_BIN:-${PODMAN_BIN:-}}}"
if [[ -z "${container_engine}" ]]; then
  container_engine="$(command -v docker || command -v podman)" || {
    echo "Docker or Podman is required." >&2
    exit 1
  }
fi
platform="${PLATFORM:-linux/amd64}"

format_args=()
if [[ "$(basename -- "${container_engine}")" == podman* ]]; then
  format_args=(--format docker)
fi

# Reuses cached layers, and with them the system packages installed then.
# NO_CACHE=1 installs the newest. pull-base-images.sh fetches newer base images.
cache_args=()
if [[ -n "${NO_CACHE:-}" ]]; then
  cache_args=(--no-cache)
fi

# docker-bake.hcl lists the images; compose.yaml defines their builds.
builds="$(node "${script_dir}/image-builds.mjs" ${names[@]+"${names[@]}"})"
images=()
while IFS=$'\t' read -r image_name context_dir dockerfile_path arg_names; do
  echo "Building ${image_name} for ${platform}"
  build_args=()
  for arg_name in ${arg_names}; do
    [[ -z "${!arg_name:-}" ]] || build_args+=(--build-arg "${arg_name}=${!arg_name}")
  done
  "${container_engine}" build \
    ${format_args[@]+"${format_args[@]}"} \
    ${cache_args[@]+"${cache_args[@]}"} \
    ${build_args[@]+"${build_args[@]}"} \
    --platform "${platform}" \
    -t "${image_name}" \
    -f "${dockerfile_path}" \
    "${context_dir}"
  images+=("${image_name}")
done <<< "${builds}"

"${container_engine}" image inspect "${images[@]}" --format '{{.RepoTags}} {{.Os}}/{{.Architecture}}'

mkdir -p "${output_dir}"
staging_dir="$(mktemp -d "${output_dir}/.rebroid-export.XXXXXX")"
trap 'rm -f -- "${staging_dir}/image.tar" "${staging_dir}/images.txt"; rmdir -- "${staging_dir}"' EXIT

for image_name in "${images[@]}"; do
  tag="${image_name##*/}"
  archive_name="rebroid-${tag/:/-}.tar"
  echo "Saving ${image_name} -> ${output_dir}/${archive_name}"
  "${container_engine}" image save --output "${staging_dir}/image.tar" "${image_name}"
  mv -f -- "${staging_dir}/image.tar" "${output_dir}/${archive_name}"
  printf '%s %s\n' "${archive_name}" "${image_name}" >> "${staging_dir}/images.txt"
done
# load-docker-images.sh reads this list.
mv -f -- "${staging_dir}/images.txt" "${output_dir}/images.txt"

# Archives from older exports, such as the per-service images before the app
# image, are no longer listed or loaded. Leave them for the user to delete.
# After an export of some images, the others may still be wanted.
leftover="Not part of this export, safe to delete"
if (( ${#names[@]} > 0 )); then
  leftover="Not part of this export, will not be loaded"
fi
for archive_path in "${output_dir}"/rebroid-*.tar; do
  [[ -e "${archive_path}" ]] || continue
  if ! grep -q "^$(basename -- "${archive_path}") " "${output_dir}/images.txt"; then
    echo "${leftover}: ${archive_path}"
  fi
done

echo "Saved Rebroid images to ${output_dir}"
