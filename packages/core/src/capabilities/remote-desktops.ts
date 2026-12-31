import { defineCapability } from "./definition";

export const remoteDesktops = defineCapability({
  features: {
    "feature.remote-desktops": {
      label: "Remote desktops",
      description:
        "Computers that Rebroid does not manage, used from the console over RDP, VNC or SSH.",
      owner: "remote-desktops",
      defaultEnabled: false,
      disablePolicy: "stop_active",
      dependencies: [],
    },
  },
  setup: {
    id: "remote-desktops",
    features: ["feature.remote-desktops"],
    requires: [],
  },
  shutdownItems: ["remote-desktop-session"],
  services: ["stream-relay"],
});
