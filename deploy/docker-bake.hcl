# Use with deploy/compose.yaml, which defines each service's build, and
# BUILDX_BAKE_FILE_RELATIVE_PATHS=1. This matrix is the one list of images:
# the release workflow, save-docker-images.sh and the Compose wiring check read
# it. external-adb runs the display-sidecar image.

variable "REBROID_IMAGE_PREFIX" {
  default = "ghcr.io/maeek/rebroid"
}

# Empty builds the local images that compose.yaml runs.
variable "REBROID_IMAGE_TAG" {
  default = ""
}

variable "REBROID_SOURCE_URL" {
  default = "https://github.com/maeek/rebroid"
}

variable "REBROID_PLATFORM" {
  default = "linux/amd64"
}

group "release" {
  targets = ["images"]
}

target "gapps-patcher" {
  context = "../apps/gapps-patcher"
}

target "images" {
  matrix = {
    image = ["orchestrator", "web", "firewall-agent", "display-sidecar", "edge", "ocr-sidecar", "gapps-patcher"]
  }

  name      = "image-${image}"
  inherits  = [image]
  platforms = [REBROID_PLATFORM]
  tags      = [notequal("", REBROID_IMAGE_TAG) ? "${REBROID_IMAGE_PREFIX}/${image}:${REBROID_IMAGE_TAG}" : "localhost/rebroid/${image}:local"]
  labels = {
    "org.opencontainers.image.source" = REBROID_SOURCE_URL
  }
}
