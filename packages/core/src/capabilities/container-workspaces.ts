import { defineCapability } from "./definition";

export const containerWorkspaces = defineCapability({
  features: {
    "feature.container-workspaces": {
      label: "Containers",
      description:
        "Browsers and desktops that run in a container and are used from the console.",
      owner: "container-workspaces",
      defaultEnabled: false,
      disablePolicy: "stop_active",
      dependencies: ["feature.docker"],
    },
  },
  setup: {
    id: "container-workspaces",
    features: ["feature.container-workspaces"],
    requires: ["docker"],
  },
  shutdownItems: ["container-workspace"],
  securityChecks: ["workspace_lan_access"],
  services: ["stream-relay"],
});
