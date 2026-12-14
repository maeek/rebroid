# Use with deploy/compose.yaml, which defines each service's build, and
# BUILDX_BAKE_FILE_RELATIVE_PATHS=1. This matrix is the one list of images:
# the release workflow, save-docker-images.sh and the Compose wiring check read
# it. The rebroid and firewall-agent services run the app image; external-adb
# runs the display-sidecar image. The orchestrator pulls the egress-adapter
# image for each egress gateway. It builds the Google Play patch worker itself
# on first use, so that one is not published.

variable "REBROID_IMAGE_PREFIX" {
  default = "ghcr.io/maeek/rebroid"
}

# A release tag, such as v1.2.3. Releases without a suffix also move latest,
# the name compose.yaml runs. Empty tags only latest.
variable "REBROID_IMAGE_TAG" {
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
    image = ["app", "display-sidecar", "ocr-sidecar", "egress-adapter"]
  }

  name      = "image-${image}"
  inherits  = [image]
  platforms = [REBROID_PLATFORM]
  tags = compact([
    notequal("", REBROID_IMAGE_TAG) ? "${REBROID_IMAGE_PREFIX}/${image}:${REBROID_IMAGE_TAG}" : "",
    length(regexall("-", REBROID_IMAGE_TAG)) == 0 ? "${REBROID_IMAGE_PREFIX}/${image}:latest" : "",
  ])
  labels = {
    "org.opencontainers.image.source"   = REBROID_SOURCE_URL
    "org.opencontainers.image.licenses" = "AGPL-3.0-or-later"
  }
  # Only the app image declares it; backups record it as the Rebroid version.
  args = {
    REBROID_VERSION = notequal("", REBROID_IMAGE_TAG) ? REBROID_IMAGE_TAG : "dev"
  }
  cache-from = notequal("", REBROID_BUILD_CACHE) ? ["type=gha,scope=image-${image}"] : []
  cache-to   = equal("write", REBROID_BUILD_CACHE) ? ["type=gha,scope=image-${image},mode=max,ignore-error=true"] : []
}
