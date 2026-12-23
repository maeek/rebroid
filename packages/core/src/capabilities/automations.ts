import { defineCapability, permanentRuntimeFeature } from "./definition";

export const automations = defineCapability({
  features: {
    "feature.ocr": {
      ...permanentRuntimeFeature,
      label: "OCR",
      description: "OCR-backed automation perception.",
      owner: "automations",
      defaultEnabled: true,
      disablePolicy: "block_new",
    },
    "feature.ai": {
      ...permanentRuntimeFeature,
      label: "AI",
      description: "AI providers, device-agent tasks, and workflow drafting.",
      owner: "automations",
      defaultEnabled: false,
      disablePolicy: "block_new",
    },
    "feature.workflows": {
      ...permanentRuntimeFeature,
      label: "Workflows",
      description: "Workflow editing, manual runs, and scheduled triggers.",
      owner: "automations",
      defaultEnabled: true,
      disablePolicy: "drain_active",
    },
  },
  services: ["ocr-sidecar"],
});
