import { defineCapability } from "./definition";

export const images = defineCapability({
  features: {
    "feature.image-builder": {
      label: "Image builds",
      description: "Custom and managed container image builds.",
      owner: "container-images",
      defaultEnabled: true,
      disablePolicy: "drain_active",
      dependencies: ["feature.docker"],
    },
  },
});
