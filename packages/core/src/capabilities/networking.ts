import { defineCapability, permanentRuntimeFeature } from "./definition";

export const networking = defineCapability({
  features: {
    "feature.firewall": {
      ...permanentRuntimeFeature,
      label: "Firewall",
      description: "Host firewall policy enforcement.",
      owner: "network-policy",
      defaultEnabled: true,
      disablePolicy: "stop_active",
    },
    "feature.egress-gateways": {
      ...permanentRuntimeFeature,
      label: "Egress gateways",
      description:
        "Route device internet traffic through VPN containers on the host.",
      owner: "network-policy",
      defaultEnabled: true,
      disablePolicy: "block_new",
      dependencies: ["feature.firewall"],
    },
  },
  services: ["firewall-agent", "egress-adapter"],
});
