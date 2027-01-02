import { defineCapability } from "./definition";

export const agents = defineCapability({
  features: {
    "feature.agents": {
      dependencies: [],
      label: "Agents",
      description:
        "Virtual machines and Docker on other servers, through an agent there or over SSH.",
      owner: "host-agents",
      defaultEnabled: true,
      disablePolicy: "stop_active",
      shownWhileUnknown: true,
    },
  },
  shutdownItems: ["agent"],
});
