# Use with deploy/compose.yaml, which defines each service's build, and
# BUILDX_BAKE_FILE_RELATIVE_PATHS=1. This matrix is the one list of images:
# the release workflow, save-docker-images.sh and the Compose wiring check read
# it. The rebroid, firewall-agent and stream-relay services run the app image;
# external-adb runs the display-sidecar image. The orchestrator pulls the
# egress-adapter image for each egress gateway; libvirt hosts run host-agent.
# The orchestrator builds the Google Play patch worker itself on first use, so
# that one is not published.

variable "REBROID_IMAGE_PREFIX" {
  default = "ghcr.io/maeek/rebroid"
}

# A release tag, such as v1.2.3. Empty tags only latest, for local builds.
variable "REBROID_IMAGE_TAG" {
  default = ""
}

# Comma-separated tags a release also moves, such as "1.2,1,latest". The
# release workflow sets them with scripts/release-metadata.mjs, so a backport
# never moves latest or a newer line.
variable "REBROID_FLOATING_TAGS" {
  default = ""
}

variable "REBROID_SOURCE_URL" {
  default = "https://github.com/maeek/rebroid"
}

variable "REBROID_PLATFORM" {
  default = "linux/amd64"
}

# The GitHub Actions layer cache, set by CI: "read" restores layers from it,
# "write" also saves every stage's layers. Empty builds without it.
variable "REBROID_BUILD_CACHE" {
  default = ""
}

group "release" {
  targets = ["images"]
}

# The app image's build, as the Compose services that run it define it.
target "app" {
  inherits = ["rebroid"]
}

target "images" {
  matrix = {
    image = ["app", "display-sidecar", "ocr-sidecar", "egress-adapter", "host-agent"]
  }

  name      = "image-${image}"
  inherits  = [image]
  platforms = [REBROID_PLATFORM]
  tags = concat(
    [notequal("", REBROID_IMAGE_TAG) ? "${REBROID_IMAGE_PREFIX}/${image}:${REBROID_IMAGE_TAG}" : "${REBROID_IMAGE_PREFIX}/${image}:latest"],
    formatlist("${REBROID_IMAGE_PREFIX}/${image}:%s", compact(split(",", REBROID_FLOATING_TAGS))),
  )
  labels = {
    "org.opencontainers.image.source"   = REBROID_SOURCE_URL
    "org.opencontainers.image.licenses" = "AGPL-3.0-or-later"
  }
  # The app image, whose backups record it, and host-agent declare it.
  args = {
    REBROID_VERSION = notequal("", REBROID_IMAGE_TAG) ? REBROID_IMAGE_TAG : "dev"
  }
  cache-from = notequal("", REBROID_BUILD_CACHE) ? ["type=gha,scope=image-${image}"] : []
  cache-to   = equal("write", REBROID_BUILD_CACHE) ? ["type=gha,scope=image-${image},mode=max,ignore-error=true"] : []
}
