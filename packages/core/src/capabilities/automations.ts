import { defineCapability } from "./definition";

export const automations = defineCapability({
  features: {
    "feature.ocr": {
      dependencies: [],
      label: "OCR",
      description: "OCR-backed automation perception.",
      owner: "automations",
      defaultEnabled: true,
      disablePolicy: "block_new",
    },
    "feature.ai": {
      dependencies: [],
      label: "AI",
      description: "AI providers, device-agent tasks, and workflow drafting.",
      owner: "automations",
      defaultEnabled: false,
      disablePolicy: "block_new",
    },
    "feature.workflows": {
      dependencies: [],
      label: "Workflows",
      description: "Workflow editing, manual runs, and scheduled triggers.",
      owner: "automations",
      defaultEnabled: true,
      disablePolicy: "drain_active",
    },
    "feature.mcp": {
      dependencies: ["feature.workflows"],
      label: "AI assistants",
      description:
        "An MCP server that lets AI assistants see and use machines with an API token.",
      owner: "automations",
      defaultEnabled: false,
      disablePolicy: "block_new",
    },
  },
  services: ["ocr-sidecar"],
});
