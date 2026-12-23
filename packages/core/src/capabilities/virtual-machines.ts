import { defineCapability, permanentRuntimeFeature } from "./definition";

export const virtualMachines = defineCapability({
  features: {
    "feature.virtual-machines": {
      ...permanentRuntimeFeature,
      label: "Virtual machines",
      description:
        "Adds the Virtual machines pages to Administration and Machines. Hosts are added under Administration → Virtual machines → Hosts.",
      owner: "virtual-machines",
      defaultEnabled: false,
      disablePolicy: "block_new",
    },
  },
  setup: {
    id: "virtual-machines",
    features: ["feature.virtual-machines"],
    requires: [],
  },
  securityChecks: [
    "vm_host_key_pinning",
    "vm_host_key_storage",
    "vm_ssh_access",
    "vm_console_limits",
  ],
  services: ["stream-relay"],
});
