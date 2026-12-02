variable "REBROID_IMAGE_PREFIX" {
  default = "ghcr.io/maeek/rebroid"
}

variable "REBROID_IMAGE_TAG" {
  default = null
}

variable "REBROID_SOURCE_URL" {
  default = "https://github.com/maeek/rebroid"
}

group "release" {
  targets = ["release-images"]
}

target "gapps-patcher" {
  context = "../apps/gapps-patcher"
}

target "release-images" {
  # external-adb uses the same image as display-sidecar in Compose.
  matrix = {
    image = ["orchestrator", "web", "firewall-agent", "display-sidecar", "edge", "ocr-sidecar", "gapps-patcher"]
  }

  name      = "release-${image}"
  inherits  = [image]
  platforms = ["linux/amd64"]
  tags      = ["${REBROID_IMAGE_PREFIX}/${image}:${REBROID_IMAGE_TAG}"]
  labels = {
    "org.opencontainers.image.source" = REBROID_SOURCE_URL
  }
}
