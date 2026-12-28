import { defineCapability } from "./definition";

export const limits = defineCapability({
  features: {
    "feature.resource-quota": {
      dependencies: [],
      label: "Resource quotas",
      description: "Per-user open machine, CPU, memory, and session limits.",
      owner: "open-machine-ledger",
      defaultEnabled: true,
      disablePolicy: "block_new",
    },
  },
});
