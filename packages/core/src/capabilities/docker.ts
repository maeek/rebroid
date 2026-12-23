import { defineCapability, permanentRuntimeFeature } from "./definition";

export const docker = defineCapability({
  features: {
    "feature.docker": {
      ...permanentRuntimeFeature,
      label: "Docker",
      description:
        "Docker administration pages for containers, images, networks and volumes, maintenance and image pulls.",
      owner: "docker",
      defaultEnabled: true,
      disablePolicy: "block_new",
      shownWhileUnknown: true,
    },
  },
  setup: { id: "docker", features: ["feature.docker"], requires: [] },
});
