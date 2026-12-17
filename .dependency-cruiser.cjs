const webFeatureDomains = [
  "applications",
  "auth",
  "automations",
  "help",
  "platform",
  "settings",
  "shell",
  "virtual-machines",
];
const noCrossWebFeatureImports = webFeatureDomains.flatMap((fromDomain) =>
  webFeatureDomains
    .filter((toDomain) => toDomain !== fromDomain)
    .map((toDomain) => ({
      name: `no-web-feature-${fromDomain}-to-${toDomain}`,
      severity: "error",
      from: { path: `^apps/web/src/features/${fromDomain}/` },
      to: { path: `^apps/web/src/features/${toDomain}/` },
    })),
);

const orchestratorDomains = [
  "android-apps",
  "apk",
  "automations",
  "container-images",
  "docker",
  "docker-maintenance",
  "egress-gateways",
  "health",
  "libvirt",
  "metrics",
  "network-policy",
  "scheduled-tasks",
  "settings",
  "system-resources",
  "virtual-machines",
];
const deviceDomains = [
  "android-apps",
  "apk",
  "container-images",
  "device-runtime",
  "display-sidecar-adb",
  "docker",
  "docker-maintenance",
  "egress-gateways",
  "network-policy",
];
const vmDomains = ["libvirt", "virtual-machines"];
const orchestratorDomainPath = (domains) =>
  `^apps/orchestrator/src/(?:${domains.join("|")})/`;
const noDeviceVmImports = [
  {
    name: "no-orchestrator-vm-to-device-imports",
    severity: "error",
    from: { path: orchestratorDomainPath(vmDomains) },
    to: { path: orchestratorDomainPath(deviceDomains) },
  },
  {
    name: "no-orchestrator-device-to-vm-imports",
    severity: "error",
    from: { path: orchestratorDomainPath(deviceDomains) },
    to: { path: orchestratorDomainPath(vmDomains) },
  },
];
const vmPlatformModules = [
  "browser-access",
  "common",
  "config",
  "database",
  "feature-flags",
  "health",
  "instance-admission",
  "logging",
  "metrics",
  "open-machine-ledger",
  "scheduled-tasks",
];
const vmImportsOnlyPlatform = [
  {
    // The VM domain stands beside the other domains: it takes platform code
    // and nothing from another domain's internals.
    name: "orchestrator-vm-imports-only-platform-modules",
    severity: "error",
    from: { path: orchestratorDomainPath(vmDomains) },
    to: {
      path: "^apps/orchestrator/src/",
      pathNot: `^apps/orchestrator/src/(?:${[...vmDomains, ...vmPlatformModules].join("|")})/`,
    },
  },
  {
    // Production code reaches the platform's services through their contracts.
    // Specs and test worlds may build the real ones.
    name: "orchestrator-vm-uses-platform-contracts",
    severity: "error",
    from: {
      path: orchestratorDomainPath(vmDomains),
      pathNot: "(?:\\.spec\\.ts$|/testing/)",
    },
    to: {
      path: "^apps/orchestrator/src/(?:health|instance-admission|open-machine-ledger|scheduled-tasks)/(?!contracts/|dto/|[^/]+\\.module\\.ts$)",
    },
  },
];
const noCrossOrchestratorPersistenceImports = orchestratorDomains.flatMap(
  (fromDomain) =>
    orchestratorDomains
      .filter((toDomain) => toDomain !== fromDomain)
      .map((toDomain) => ({
        name: `no-orchestrator-${fromDomain}-to-${toDomain}-persistence`,
        severity: "error",
        from: { path: `^apps/orchestrator/src/${fromDomain}/` },
        to: {
          path: `^apps/orchestrator/src/${toDomain}/(?:persistence/(?![^/]+\\.module\\.ts$)|entities/|[^/]+\\.entity\\.ts$|.+/entities/)`,
        },
      })),
);

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true, dependencyTypesNot: ["type-only"] },
    },
    {
      name: "no-unresolved-imports",
      severity: "error",
      from: {},
      to: { couldNotResolve: true, path: "^@/" },
    },
    {
      name: "packages-do-not-import-apps",
      severity: "error",
      from: { path: "^packages/" },
      to: { path: "^apps/" },
    },
    {
      // A standalone protocol library knows nothing about Rebroid.
      name: "libvirt-rpc-is-standalone",
      severity: "error",
      from: { path: "^packages/libvirt-rpc/" },
      to: { path: "^(?:apps/|packages/core/|@rebroid/core(?:/|$))" },
    },
    {
      // A standalone protocol library knows nothing about Rebroid.
      name: "rfb-is-standalone",
      severity: "error",
      from: { path: "^packages/rfb/" },
      to: { path: "^(?:apps/|packages/core/|@rebroid/core(?:/|$))" },
    },
    {
      // The VM domain owns the console pipe and its fake RFB server wiring. The
      // libvirt console adapter runs the security handshake (the VNC password
      // never leaves it) and its fake and contract suite speak RFB; the console
      // integration suites speak it to a real QEMU.
      name: "rfb-only-through-orchestrator-virtual-machines",
      severity: "error",
      from: {
        path: "^(?:apps/(?!orchestrator/src/(?:virtual-machines|libvirt/(?:console|testing|integration))/|web/src/shared/ui/console-player/[^/]+\\.test-support\\.ts$)|packages/(?!rfb/))",
      },
      to: { path: "^(?:packages/rfb/|@rebroid/rfb(?:/|$))" },
    },
    {
      // The orchestrator libvirt module adapts the client to Rebroid contracts.
      name: "libvirt-rpc-only-through-orchestrator-libvirt",
      severity: "error",
      from: {
        path: "^(?:apps/(?!orchestrator/src/libvirt/)|packages/(?!libvirt-rpc/))",
      },
      to: { path: "^(?:packages/libvirt-rpc/|@rebroid/libvirt-rpc(?:/|$))" },
    },
    {
      // The open-machine ledger is shared by every domain and imports none.
      name: "open-machine-ledger-imports-no-domain",
      severity: "error",
      from: { path: "^apps/orchestrator/src/open-machine-ledger/" },
      to: {
        path: "^apps/orchestrator/src/(?!open-machine-ledger/|common/|database/|feature-flags/)",
      },
    },
    ...noCrossWebFeatureImports,
    ...noCrossOrchestratorPersistenceImports,
    ...noDeviceVmImports,
    ...vmImportsOnlyPlatform,
    {
      name: "orchestrator-ports-do-not-import-adapters",
      severity: "error",
      from: {
        path: "^apps/orchestrator/src/.+\\.port\\.ts$",
      },
      to: {
        path: "^apps/orchestrator/src/(?:.+/(?:controllers|dto|entities|persistence|services)/|.+\\.entity\\.ts$)",
      },
    },
    {
      name: "orchestrator-controllers-do-not-import-repositories",
      severity: "error",
      from: { path: "^apps/orchestrator/src/.+/controllers/" },
      to: {
        path: "^apps/orchestrator/src/.+/(persistence/|[^/]+\\.repository\\.ts$)",
      },
    },
    {
      // Domains register their scheduled-task actions; the scheduler knows none of them.
      name: "scheduled-tasks-import-no-domain-module",
      severity: "error",
      from: { path: "^apps/orchestrator/src/scheduled-tasks/" },
      to: {
        path: "^apps/orchestrator/src/(?!scheduled-tasks/|common/|database/|feature-flags/)",
      },
    },
    {
      name: "no-orchestrator-http-from-domain",
      severity: "error",
      from: {
        path: "^apps/orchestrator/src/(android-apps|apk)/.+/(services|utils)/",
      },
      to: { path: "/controllers/" },
    },
    {
      name: "orchestrator-docker-only-through-public-surface",
      severity: "error",
      from: { path: "^apps/orchestrator/src/(?!docker/)" },
      to: {
        path: "^apps/orchestrator/src/docker/(?!contracts/|docker\\.module\\.ts$|docker\\.types\\.ts$)",
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      name: "orchestrator-libvirt-only-through-public-surface",
      severity: "error",
      from: { path: "^apps/orchestrator/src/(?!libvirt/)" },
      to: {
        path: "^apps/orchestrator/src/libvirt/(?!contracts/|testing/|libvirt\\.module\\.ts$)",
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      // The in-memory fake of the libvirt contracts is for specs of other
      // modules, so tests of the domain need no daemon. Production code and
      // test helpers that are not specs stay out.
      name: "orchestrator-libvirt-testing-only-from-specs",
      severity: "error",
      from: {
        path: "^apps/orchestrator/src/(?!libvirt/)",
        pathNot: "\\.spec\\.ts$",
      },
      to: {
        path: "^apps/orchestrator/src/libvirt/testing/",
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      name: "automations-android-only-through-public-surface",
      severity: "error",
      from: { path: "^apps/orchestrator/src/automations/" },
      to: {
        path: "^apps/orchestrator/src/android-apps/(?!contracts/|android-apps\\.module\\.ts$)",
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      name: "display-sidecar-shared-is-a-leaf",
      severity: "error",
      from: { path: "^apps/display-sidecar/src/modules/shared/" },
      to: { path: "^apps/display-sidecar/src/modules/(?!shared/)" },
    },
    {
      // scrcpy may reuse the viewer's browser-safe codec helpers only.
      name: "display-sidecar-lower-modules-do-not-import-display",
      severity: "error",
      from: {
        path: "^apps/display-sidecar/src/modules/(adb|external-adb|health|scrcpy|shared)/",
      },
      to: {
        path: "^apps/display-sidecar/src/modules/display/(?!viewer/src/)",
      },
    },
    {
      name: "display-sidecar-viewer-is-browser-only",
      severity: "error",
      from: { path: "^apps/display-sidecar/src/modules/display/viewer/src/" },
      to: {
        path: "^apps/display-sidecar/src/(?!modules/display/viewer/src/)",
      },
    },
    {
      name: "no-web-shared-to-feature",
      severity: "error",
      from: { path: "^apps/web/src/shared/" },
      to: { path: "^apps/web/src/features/" },
    },
    {
      name: "no-web-shared-ui-to-server",
      severity: "error",
      from: { path: "^apps/web/src/shared/ui/" },
      to: { path: "^apps/web/src/server/" },
    },
    {
      name: "no-web-shared-model-to-server",
      severity: "error",
      from: { path: "^apps/web/src/shared/model/" },
      to: { path: "^apps/web/src/server/" },
    },
    {
      name: "no-web-server-to-ui",
      severity: "error",
      from: { path: "^apps/web/src/server/" },
      to: { path: "^apps/web/src/(components|features|shared/ui)/" },
    },
    {
      name: "generated-orchestrator-contracts-only-through-web-boundaries",
      severity: "error",
      from: {
        path: "^apps/web/src/(?!server/orchestrator/|shared/contracts/)",
      },
      to: { path: "^packages/orchestrator-contracts/" },
    },
  ],
  options: {
    tsConfig: { fileName: ".dependency-cruiser.tsconfig.json" },
    exclude: "(^|/)(node_modules|\\.next|dist)(/|$)",
    doNotFollow: { path: "node_modules" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: [
        "@rebroid/source",
        "import",
        "require",
        "node",
        "default",
      ],
      extensions: [".ts", ".tsx", ".js", ".mjs"],
    },
  },
};
