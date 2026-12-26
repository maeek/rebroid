const webFeatureDomains = [
  "applications",
  "auth",
  "automations",
  "container-workspaces",
  "help",
  "machines",
  "platform",
  "remote-desktops",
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
  "container-workspaces",
  "docker",
  "docker-maintenance",
  "egress-gateways",
  "health",
  "host-agents",
  "libvirt",
  "metrics",
  "network-policy",
  "remote-desktops",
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
const vmDomainOrder = {
  // virtual-machines uses libvirt.
  name: "orchestrator-libvirt-does-not-import-virtual-machines",
  severity: "error",
  from: { path: orchestratorDomainPath(["libvirt"]) },
  to: { path: orchestratorDomainPath(["virtual-machines"]) },
};
const platformModules = [
  "browser-access",
  "browser-events",
  "common",
  "config",
  "database",
  "feature-flags",
  "health",
  "host-disk",
  "instance-admission",
  "logging",
  "metrics",
  "open-machine-ledger",
  "raw-routes",
  "scheduled-tasks",
  "security-audit",
  "workflow-targets",
];
const importsOnly = (from, to) => ({
  from: { path: orchestratorDomainPath(from) },
  to: {
    path: "^apps/orchestrator/src/",
    pathNot: orchestratorDomainPath([...from, ...to]),
  },
});
const notFromSpecs = "(?:\\.spec\\.ts$|/testing/)";
const standsBesideTheDomains = [
  {
    // The VM domain stands beside the other domains: it takes platform code
    // and nothing from another domain's internals.
    name: "orchestrator-vm-imports-only-platform-modules",
    severity: "error",
    ...importsOnly(vmDomains, [
      "console-sessions",
      "host-agents",
      "saved-sign-ins",
      "stream-relay",
      ...platformModules,
    ]),
  },
  {
    // Host agents serve any domain with a host, so they know none of them.
    name: "orchestrator-host-agents-import-only-platform-modules",
    severity: "error",
    ...importsOnly(["host-agents"], platformModules),
  },
  {
    // The relay's client is shared by machine kinds and knows none of them.
    name: "orchestrator-stream-relay-imports-only-platform-modules",
    severity: "error",
    ...importsOnly(["stream-relay"], platformModules),
  },
  {
    // The bookkeeping of console sessions is plain code for any machine kind.
    name: "orchestrator-console-sessions-import-only-common",
    severity: "error",
    ...importsOnly(["console-sessions"], ["common"]),
  },
  {
    // Container workspaces are a kind of their own beside devices and machines.
    name: "orchestrator-container-workspaces-import-no-other-kind",
    severity: "error",
    ...importsOnly(
      ["container-workspaces"],
      [
        "console-sessions",
        "docker",
        "egress-gateways",
        "network-policy",
        "stream-relay",
        ...platformModules,
      ],
    ),
  },
  {
    // Rebroid manages nothing of a remote desktop, so no backend is there for it.
    name: "orchestrator-remote-desktops-import-only-platform-modules",
    severity: "error",
    ...importsOnly(
      ["remote-desktops"],
      [
        "console-sessions",
        "saved-sign-ins",
        "stream-relay",
        ...platformModules,
      ],
    ),
  },
  {
    // Saved sign-ins serve several kinds of machine and know none of them.
    name: "orchestrator-saved-sign-ins-import-only-platform-modules",
    severity: "error",
    ...importsOnly(
      ["saved-sign-ins"],
      ["console-sessions", ...platformModules],
    ),
  },
  {
    name: "orchestrator-saved-sign-ins-through-contracts",
    severity: "error",
    from: {
      path: "^apps/orchestrator/src/(?!saved-sign-ins/)",
      pathNot: notFromSpecs,
    },
    to: {
      path: "^apps/orchestrator/src/saved-sign-ins/(?!contracts/|saved-sign-ins\\.module\\.ts$)",
    },
  },
  {
    // The firewall's policy service has no port yet, so its file is allowed.
    name: "orchestrator-container-workspaces-use-network-policy-contracts",
    severity: "error",
    from: {
      path: orchestratorDomainPath(["container-workspaces"]),
      pathNot: notFromSpecs,
    },
    to: {
      path: "^apps/orchestrator/src/network-policy/(?!contracts/|services/network-policy\\.service\\.ts$|[^/]+\\.module\\.ts$)",
    },
  },
  {
    name: "orchestrator-container-workspaces-use-egress-gateways-contracts",
    severity: "error",
    from: {
      path: orchestratorDomainPath(["container-workspaces"]),
      pathNot: notFromSpecs,
    },
    to: {
      path: "^apps/orchestrator/src/egress-gateways/(?!contracts/|egress-gateways\\.module\\.ts$)",
    },
  },
  {
    // Production code reaches the platform's services through their contracts.
    // Specs and test worlds may build the real ones.
    name: "orchestrator-platform-only-through-contracts",
    severity: "error",
    from: {
      path: orchestratorDomainPath([
        ...vmDomains,
        "container-workspaces",
        "host-agents",
        "remote-desktops",
        "stream-relay",
      ]),
      pathNot: notFromSpecs,
    },
    to: {
      path: "^apps/orchestrator/src/(?:browser-events|health|host-disk|instance-admission|open-machine-ledger|raw-routes|scheduled-tasks|security-audit|workflow-targets)/(?!contracts/|dto/|[^/]+\\.module\\.ts$)",
    },
  },
];
// Who may use a module that several domains share, and what of it.
const sharedModuleConsumers = [
  {
    // A virtual machine reaches its host's agent through libvirt. The
    // application's own spec checks the whole graph.
    name: "orchestrator-host-agents-consumers",
    severity: "error",
    from: {
      path: "^apps/orchestrator/src/(?!(?:docker|host-agents|libvirt)/|app\\.module\\.spec\\.ts$)",
    },
    to: { path: orchestratorDomainPath(["host-agents"]) },
  },
  {
    // The link to the agents is theirs. Others get its port, specs its fakes.
    name: "orchestrator-host-agents-only-through-public-surface",
    severity: "error",
    from: {
      path: "^apps/orchestrator/src/(?!host-agents/)",
      pathNot: notFromSpecs,
    },
    to: {
      path: "^apps/orchestrator/src/host-agents/(?!contracts/|host-agents\\.module\\.ts$)",
    },
  },
  {
    // Only the kinds whose screens are streamed need the relay.
    name: "orchestrator-stream-relay-consumers",
    severity: "error",
    from: {
      path: "^apps/orchestrator/src/(?!(?:container-workspaces|libvirt|remote-desktops|stream-relay|virtual-machines)/|app\\.module\\.(?:spec\\.)?ts$)",
    },
    to: { path: orchestratorDomainPath(["stream-relay"]) },
  },
  {
    // The connection to the relay and its secret stay in the module.
    name: "orchestrator-stream-relay-only-through-public-surface",
    severity: "error",
    from: {
      path: "^apps/orchestrator/src/(?!stream-relay/)",
      pathNot: notFromSpecs,
    },
    to: {
      path: "^apps/orchestrator/src/stream-relay/(?!contracts/|stream-relay\\.module\\.ts$)",
    },
  },
  {
    // Only the kinds with console sessions need their bookkeeping.
    name: "orchestrator-console-sessions-consumers",
    severity: "error",
    from: {
      path: "^apps/orchestrator/src/(?!(?:console-sessions|container-workspaces|remote-desktops|saved-sign-ins|virtual-machines)/)",
    },
    to: { path: orchestratorDomainPath(["console-sessions"]) },
  },
  {
    // The kind registers itself, so only the application module names it.
    // Backups ask whether an instance has any.
    name: "orchestrator-container-workspaces-only-from-app-module",
    severity: "error",
    from: {
      path: "^apps/orchestrator/src/(?!(?:backups|container-workspaces)/|app\\.module\\.(?:spec\\.)?ts$)",
    },
    to: { path: orchestratorDomainPath(["container-workspaces"]) },
  },
  {
    name: "orchestrator-backups-use-container-workspaces-contracts",
    severity: "error",
    from: { path: orchestratorDomainPath(["backups"]), pathNot: notFromSpecs },
    to: {
      path: "^apps/orchestrator/src/container-workspaces/(?!contracts/|container-workspaces\\.module\\.ts$)",
    },
  },
  {
    // As for container workspaces.
    name: "orchestrator-remote-desktops-only-from-app-module",
    severity: "error",
    from: {
      path: "^apps/orchestrator/src/(?!(?:backups|remote-desktops)/|app\\.module\\.(?:spec\\.)?ts$)",
    },
    to: { path: orchestratorDomainPath(["remote-desktops"]) },
  },
  {
    name: "orchestrator-backups-use-remote-desktops-contracts",
    severity: "error",
    from: { path: orchestratorDomainPath(["backups"]), pathNot: notFromSpecs },
    to: {
      path: "^apps/orchestrator/src/remote-desktops/(?!contracts/|remote-desktops\\.module\\.ts$)",
    },
  },
];
const backendModules = [
  "docker",
  "device-runtime",
  "display-sidecar-adb",
  "libvirt",
  "host-agents",
];
// The modules of every machine kind.
const anyKind = {
  path: orchestratorDomainPath([
    "android-apps",
    "apk",
    "container-workspaces",
    "remote-desktops",
    "virtual-machines",
  ]),
};
const kindsRegisterThemselves = [
  {
    name: "orchestrator-backends-import-no-kind",
    severity: "error",
    from: { path: orchestratorDomainPath(backendModules) },
    to: anyKind,
  },
  {
    // What a kind adds to these it registers from its own folder.
    name: "orchestrator-neutral-services-import-no-kind",
    severity: "error",
    from: {
      path: orchestratorDomainPath([
        "browser-events",
        "health",
        "logging",
        "metrics",
        "network-policy",
        "raw-routes",
        "security-audit",
        "system-resources",
        "workflow-targets",
      ]),
    },
    to: anyKind,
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
      // The console sessions sign in to VNC servers and pipe their screens, and
      // the VM domain's automations are clients of them. The adapter's console runs the security handshake (the VNC password never
      // leaves it) and its fake and contract suite speak RFB; the console
      // integration suites speak it to a real QEMU. The web console player
      // types with its keyboard layouts and tests against its fake server.
      name: "rfb-only-through-orchestrator-consoles",
      severity: "error",
      from: {
        path: "^(?:apps/(?!orchestrator/(?:src/(?:console-sessions|virtual-machines)|benchmarks)/|web/src/shared/ui/console-player/(?:console-text|[^/]+\\.test-support)\\.ts$)|packages/(?!rfb/|libvirt-adapter/src/(?:console|testing|integration)/))",
      },
      to: { path: "^(?:packages/rfb/|@rebroid/rfb(?:/|$))" },
    },
    {
      // The adapter turns the client into Rebroid contracts.
      name: "libvirt-rpc-only-through-libvirt-adapter",
      severity: "error",
      from: { path: "^(?:apps/|packages/(?!libvirt-(?:rpc|adapter)/))" },
      to: { path: "^(?:packages/libvirt-rpc/|@rebroid/libvirt-rpc(?:/|$))" },
    },
    {
      // Only what owns the hosts makes them. Everyone else gets their ports.
      name: "libvirt-adapter-root-only-through-its-hosts",
      severity: "error",
      from: {
        path: "^(?:apps/(?!orchestrator/src/libvirt/|host-agent/src/)|packages/(?!libvirt-adapter/))",
      },
      to: {
        path: "^(?:packages/libvirt-adapter/src/(?!contracts/|testing/)|@rebroid/libvirt-adapter$)",
      },
    },
    {
      // Only the orchestrator reaches hosts over SSH. The agent, and what it
      // loads of the adapter, has none of it.
      name: "libvirt-over-ssh-only-through-orchestrator-libvirt",
      severity: "error",
      from: {
        path: "^(?:apps/(?!orchestrator/src/libvirt/)|packages/(?!libvirt-rpc/|libvirt-adapter/src/(?:ssh|testing|integration)/))",
      },
      to: {
        path: [
          "^packages/libvirt-(?:adapter/src/ssh/|rpc/src/ssh\\.ts$)",
          "^@rebroid/libvirt-(?:adapter|rpc)/ssh$",
        ],
      },
    },
    {
      // The library itself also opens the shells of console sessions.
      name: "ssh2-only-through-its-consumers",
      severity: "error",
      from: {
        path: "^(?:apps/(?!orchestrator/src/(?:console-sessions/ssh|libvirt)/)|packages/(?!libvirt-rpc/|libvirt-adapter/src/(?:ssh|testing|integration)/))",
      },
      to: { path: "node_modules/ssh2/" },
    },
    {
      name: "libvirt-adapter-contracts",
      severity: "error",
      from: {
        path: "^(?:apps/(?!orchestrator/src/(?:config|libvirt|virtual-machines)/|host-agent/src/)|packages/(?!libvirt-adapter/))",
      },
      to: {
        path: "^(?:packages/libvirt-adapter/src/contracts/|@rebroid/libvirt-adapter/contracts$)",
      },
    },
    {
      name: "libvirt-adapter-testing-only-from-specs",
      severity: "error",
      from: {
        path: "^(?:apps|packages)/",
        pathNot: "(?:\\.spec\\.ts$|/(?:testing|integration)/)",
      },
      to: {
        path: "^(?:packages/libvirt-adapter/src/testing/|@rebroid/libvirt-adapter/testing$)",
      },
    },
    {
      // Only what owns the engines makes them. Everyone else gets their ports.
      name: "engine-adapter-root-only-through-its-hosts",
      severity: "error",
      from: {
        path: "^(?:apps/(?!orchestrator/src/docker/|host-agent/src/)|packages/(?!engine-adapter/))",
      },
      to: {
        path: "^(?:packages/engine-adapter/src/(?!contracts/|testing/)|@rebroid/engine-adapter$)",
      },
    },
    {
      // Docker's pages and images speak its types, and common its errors.
      name: "engine-adapter-contracts",
      severity: "error",
      from: {
        path: "^(?:apps/(?!orchestrator/src/(?:common|container-images|docker|docker-maintenance)/|host-agent/src/)|packages/(?!engine-adapter/))",
      },
      to: {
        path: "^(?:packages/engine-adapter/src/contracts/|@rebroid/engine-adapter/contracts$)",
      },
    },
    {
      // Whoever reads the contracts must not load the engine's client.
      name: "engine-adapter-contracts-stand-alone",
      severity: "error",
      from: { path: "^packages/engine-adapter/src/contracts/" },
      to: {
        path: "(?:^packages/engine-adapter/src/(?!contracts/)|/node_modules/dockerode/)",
      },
    },
    {
      // The fakes load jest and no build contains them.
      name: "engine-adapter-testing-only-from-specs",
      severity: "error",
      from: {
        path: "^(?:apps|packages)/",
        pathNot: "(?:\\.spec\\.ts$|/testing/)",
      },
      to: {
        path: "^(?:packages/engine-adapter/src/testing/|@rebroid/engine-adapter/testing$)",
      },
    },
    {
      // Type-only imports are exempt. The engine's client stays with its adapter
      // and the orchestrator's own Docker work.
      name: "dockerode-only-through-the-engine-adapter",
      severity: "error",
      from: {
        path: "^(?:apps/(?!orchestrator/src/docker/)|packages/(?!engine-adapter/))",
      },
      to: { path: "(?:/node_modules/dockerode/|^dockerode$)" },
    },
    {
      name: "agent-protocol-consumers",
      severity: "error",
      from: {
        path: "^(?:apps/(?!orchestrator/(?:src/(?:docker|host-agents|libvirt)|benchmarks)/|host-agent/src/)|packages/(?!agent-protocol/|engine-adapter/|libvirt-adapter/))",
      },
      to: {
        path: "^(?:packages/agent-protocol/|@rebroid/agent-protocol(?:/|$))",
      },
    },
    {
      // It carries named operations and knows nothing about what they do.
      name: "agent-protocol-is-standalone",
      severity: "error",
      from: { path: "^packages/agent-protocol/" },
      to: { path: "^(?:apps/|packages/(?!agent-protocol/)|@rebroid/)" },
    },
    {
      // Type-only imports are exempt. Browser code takes its limits from the one
      // file without zod.
      name: "virtual-machine-schemas-only-through-the-servers",
      severity: "error",
      from: {
        path: "^(?:apps/(?!orchestrator/src/virtual-machines/|web/src/server/)|packages/(?!core/))",
      },
      to: { path: "^packages/core/src/virtual-machines/(?!limits\\.ts$)" },
    },
    {
      // zod and the schemas would grow the client bundle. Exempt are route
      // handlers, which run on the server, the files forms check with, and the
      // values and error codes, which have no zod.
      name: "contract-helpers-only-through-the-servers",
      severity: "error",
      from: { path: "^apps/web/src/(?!server/|app/api/)" },
      to: {
        path: "^packages/core/src/(?:contracts/(?!(?:settings-forms|backup-files|container-workspace-values|machine-file-values|remote-desktop-values|error-codes)\\.ts$)|automation/targets\\.ts$)",
      },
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
    vmDomainOrder,
    ...standsBesideTheDomains,
    ...sharedModuleConsumers,
    ...kindsRegisterThemselves,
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
        path: "^apps/orchestrator/src/docker/(?!contracts/|testing/|docker\\.module\\.ts$|docker\\.types\\.ts$)",
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      // The fake engine is for specs of other modules and their test worlds,
      // so their tests need no engine. Production code stays out.
      name: "orchestrator-docker-testing-only-from-specs",
      severity: "error",
      from: {
        path: "^apps/orchestrator/src/(?!docker/)",
        pathNot: "(?:\\.spec\\.ts$|/testing/)",
      },
      to: {
        path: "^apps/orchestrator/src/docker/testing/",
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
      // The fake hosts are for specs of other modules and their test worlds,
      // so tests of the domain need no daemon. Production code stays out.
      name: "orchestrator-libvirt-testing-only-from-specs",
      severity: "error",
      from: {
        path: "^apps/orchestrator/src/(?!libvirt/)",
        pathNot: "(?:\\.spec\\.ts$|/testing/)",
      },
      to: {
        path: "^apps/orchestrator/src/libvirt/testing/",
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      // The engine finds every machine through workflow-targets. Only the
      // commands and egress routes that are Android's own use its contract.
      name: "automations-engine-does-not-import-android",
      severity: "error",
      from: {
        path: "^apps/orchestrator/src/automations/",
        pathNot:
          "^apps/orchestrator/src/automations/(?:commands|dto|egress)/|\\.spec\\.ts$|/testing/",
      },
      to: { path: "^apps/orchestrator/src/(?:android-apps|apk)/" },
    },
    {
      name: "automations-android-only-through-public-surface",
      severity: "error",
      from: {
        path: "^apps/orchestrator/src/automations/",
        pathNot: "\\.spec\\.ts$|/testing/",
      },
      to: {
        path: "^apps/orchestrator/src/android-apps/(?!contracts/|android-apps\\.module\\.ts$)",
      },
    },
    {
      name: "android-does-not-import-the-workflow-engine",
      severity: "error",
      from: {
        path: "^apps/orchestrator/src/android-apps/",
        pathNot: "\\.spec\\.ts$|/testing/",
      },
      to: { path: "^apps/orchestrator/src/automations/" },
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
    // Rules name these two packages, so imports of them stay in the graph.
    exclude:
      "(^|/)(node_modules(?!/(\\.pnpm/)?(dockerode|ssh2)[@/])|\\.next|dist)(/|$)",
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
