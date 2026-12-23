import { defineCapability, permanentRuntimeFeature } from "./definition";

export const android = defineCapability({
  features: {
    "feature.android": {
      ...permanentRuntimeFeature,
      label: "Android",
      description:
        "Managed devices, External devices and Android administration.",
      owner: "android-apps",
      defaultEnabled: true,
      disablePolicy: "stop_active",
      dependencies: ["feature.docker"],
      shownWhileUnknown: true,
    },
    "feature.external-devices": {
      ...permanentRuntimeFeature,
      label: "External devices",
      description:
        "Enrollment, viewer sessions, and automation for USB and TCP Android devices.",
      owner: "android-apps",
      defaultEnabled: false,
      disablePolicy: "stop_active",
      dependencies: ["feature.android"],
    },
    "feature.display-virtual": {
      ...permanentRuntimeFeature,
      label: "Virtual displays",
      description: "Extra virtual displays in the device viewer.",
      owner: "display",
      defaultEnabled: false,
      disablePolicy: "drain_active",
      appliesWhile: "feature.android",
    },
    "feature.display-webrtc": {
      ...permanentRuntimeFeature,
      label: "WebRTC streaming",
      description: "Live viewer streaming over WebRTC.",
      owner: "display",
      defaultEnabled: true,
      disablePolicy: "drain_active",
      appliesWhile: "feature.android",
    },
  },
  setup: {
    id: "android",
    features: ["feature.android"],
    requires: ["docker"],
  },
  shutdownItems: ["managed-device", "external-device"],
  securityChecks: [
    "container_profile",
    "container_security_options",
    "device_mappings",
    "cgroup_namespace",
    "cgroup_version",
    "engine_seccomp",
    "user_namespaces",
    "unprivileged_bpf",
    "host_virtualization",
    "host_gpu",
    "kernel_updates",
  ],
  services: ["display-sidecar", "external-adb"],
});
