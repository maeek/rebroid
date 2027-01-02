import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  environmentBoolean,
  environmentCsv,
  environmentNumber,
} from './environment-values';
import { defaultRedroidImage } from '@rebroid/core/android/redroid-runtime';
import { metricRetentionDays } from '@rebroid/core/contracts/metric-values';
import {
  consoleSocketDirsOf,
  defaultConsoleSocketDir,
  defaultConsoleVideo,
} from '@rebroid/libvirt-adapter/contracts';
import { redroidContainerProfileFromEnvironment } from './redroid-container-profile';
import { parseWorkspaceSubnets } from './workspace-subnets';

type Environment = NodeJS.ProcessEnv;

export const buildAppConfigSections = (
  env: Environment,
  sharedSecret: string | undefined,
  resourcePrefix: string,
) => ({
  docker: dockerSection(env, resourcePrefix),
  hostDisk: {
    // Null: the smaller of 10 GiB and 5 % of the disk. Zero: no minimum.
    minimumFreeGb: environmentNumber(env.HOST_DISK_MIN_FREE_GB, null),
  },
  lifecycle: {
    maxConcurrentJobs: environmentNumber(env.MAX_CONCURRENT_LIFECYCLE_JOBS, 4),
  },
  firewallAgent: {
    // No default: compose.yaml names the socket only when the agent is installed.
    socketPath: env.FIREWALL_AGENT_SOCKET?.trim() || '',
    sharedSecret: env.FIREWALL_AGENT_SHARED_SECRET || sharedSecret || '',
  },
  streamRelay: streamRelaySection(env, sharedSecret),
  networkPolicy: networkPolicySection(env),
  container: {
    image: env.CONTAINER_IMAGE ?? defaultRedroidImage,
  },
  redroid: redroidSection(env),
  displaySidecar: displaySidecarSection(env, resourcePrefix),
  gappsPatcher: gappsPatcherSection(env),
  egressAdapter: egressAdapterSection(env),
  egressGateways: {
    // Asked only when an admin tests a gateway.
    exitIpUrl: env.EGRESS_EXIT_IP_URL?.trim() || 'https://ipinfo.io/json',
  },
  libvirt: libvirtSection(env),
  hostAgents: hostAgentsSection(env),
  virtualMachines: virtualMachinesSection(env),
  containerWorkspaces: containerWorkspacesSection(env),
  ocr: ocrSection(env),
  backups: backupsSection(env),
  metrics: {
    // How long the graphs of hosts and containers go back.
    retentionDays: environmentNumber(
      env.METRICS_RETENTION_DAYS,
      metricRetentionDays.default,
    ),
  },
});

const dockerSection = (env: Environment, resourcePrefix: string) => ({
  socketPath: env.DOCKER_SOCKET_PATH ?? '/var/run/docker.sock',
  resourcePrefix,
  stoppingStaleTimeoutSeconds: environmentNumber(
    env.DOCKER_STOPPING_STALE_TIMEOUT_SECONDS,
    60,
  ),
  requestTimeoutMs: environmentNumber(env.DOCKER_REQUEST_TIMEOUT_MS, 60_000),
  slowRequestWarningMs: environmentNumber(
    env.DOCKER_SLOW_REQUEST_WARNING_MS,
    5_000,
  ),
  maxConcurrentReads: environmentNumber(env.DOCKER_MAX_CONCURRENT_READS, 8),
  longOperationTimeoutMs: environmentNumber(
    env.DOCKER_LONG_OPERATION_TIMEOUT_MS,
    1_800_000,
  ),
  maxConcurrentLongOperations: environmentNumber(
    env.DOCKER_MAX_CONCURRENT_LONG_OPERATIONS,
    4,
  ),
});

const streamRelaySection = (
  env: Environment,
  sharedSecret: string | undefined,
) => ({
  // No default: compose.yaml names the socket only when the relay is installed.
  socketPath: env.STREAM_RELAY_SOCKET?.trim() || '',
  sharedSecret: env.STREAM_RELAY_SHARED_SECRET?.trim() || sharedSecret || '',
  // Where container workspaces get their networks from. The relay is given the same ranges.
  workspaceSubnets: parseWorkspaceSubnets(
    env.CONTAINER_WORKSPACE_SUBNETS?.trim() || '10.213.0.0/16',
  ),
});

const networkPolicySection = (env: Environment) => ({
  apiHost:
    env.NETWORK_POLICY_API_HOST || env.ORCHESTRATOR_API_HOST || undefined,
  apiCidrs: environmentCsv(env.NETWORK_POLICY_API_CIDRS, []),
  bootstrap: environmentBoolean(env.FIREWALL_POLICY_BOOTSTRAP, true),
  defaultAllowDestinations: environmentCsv(
    env.NETWORK_POLICY_DEFAULT_ALLOW_DESTINATIONS,
    ['API_IP', 'GATEWAY_IP'],
  ),
});

const redroidSection = (env: Environment) => {
  const containerProfile = redroidContainerProfileFromEnvironment(env);
  return {
    dataMountPath: env.REDROID_DATA_MOUNT_PATH ?? '/data',
    adbPort: environmentNumber(env.REDROID_ADB_PORT, 5555),
    containerProfile,
    // Whether Android can reach the host. A restricted container keeps SYS_ADMIN and a writable
    // /sys, so it counts as privileged for every permission check.
    privileged: containerProfile !== 'unprivileged',
    bootTimeoutSeconds: environmentNumber(
      env.REDROID_BOOT_TIMEOUT_SECONDS,
      300,
    ),
    collectBootEvents: environmentBoolean(
      env.REDROID_COLLECT_BOOT_EVENTS,
      false,
    ),
    adbTimeoutSeconds: environmentNumber(env.REDROID_ADB_TIMEOUT_SECONDS, 120),
    cgroupnsMode: env.REDROID_CGROUPNS_MODE ?? 'private',
    provisioningStaleTimeoutSeconds: environmentNumber(
      env.REDROID_PROVISIONING_STALE_TIMEOUT_SECONDS,
      600,
    ),
    defaultInactivityTimeoutSeconds: environmentNumber(
      env.DEFAULT_INACTIVITY_TIMEOUT_SECONDS,
      900,
    ),
    maxApkUploadSizeMb: environmentNumber(env.MAX_APK_UPLOAD_SIZE_MB, 100),
    securityOptions: environmentCsv(env.CONTAINER_SECURITY_OPTS, []),
    devices: environmentCsv(env.REDROID_DEVICES, []),
    optionalDevices: environmentCsv(env.REDROID_OPTIONAL_DEVICES, [
      '/dev/ashmem:/dev/ashmem:rwm',
    ]),
  };
};

const displaySidecarSection = (env: Environment, resourcePrefix: string) => {
  const containerName =
    env.DISPLAY_SIDECAR_CONTAINER_NAME ?? `${resourcePrefix}-display-sidecar`;
  const port = environmentNumber(env.DISPLAY_SIDECAR_PORT, 8000);
  const defaultBuildContext = existsSync('/app/display-sidecar')
    ? '/app/display-sidecar'
    : '../display-sidecar';

  return {
    containerId: env.DISPLAY_SIDECAR_CONTAINER_ID || undefined,
    containerName,
    image: env.DISPLAY_SIDECAR_IMAGE ?? 'rebroid/display-sidecar:latest',
    buildContext: resolve(
      env.DISPLAY_SIDECAR_BUILD_CONTEXT ?? defaultBuildContext,
    ),
    autoStart: environmentBoolean(env.DISPLAY_SIDECAR_AUTO_START, true),
    platformNetwork: env.DISPLAY_SIDECAR_PLATFORM_NETWORK || undefined,
    port,
    publishedHostPort: environmentNumber(
      env.DISPLAY_SIDECAR_PUBLISHED_HOST_PORT,
      0,
    ),
    internalBaseUrl:
      env.DISPLAY_SIDECAR_INTERNAL_BASE_URL ??
      `http://${containerName}:${port}`,
    player: env.DISPLAY_SIDECAR_PLAYER ?? 'webcodecs',
    webrtcUdpPort: env.DISPLAY_WEBRTC_UDP_PORT ?? 40_000,
    webrtcIceHost: env.DISPLAY_WEBRTC_ICE_HOST ?? '',
  };
};

const gappsPatcherSection = (env: Environment) => {
  const defaultBuildContext = existsSync('/app/gapps-patcher')
    ? '/app/gapps-patcher'
    : '../gapps-patcher';
  return {
    image: env.GAPPS_PATCHER_IMAGE ?? 'localhost/rebroid/gapps-patcher:local',
    buildContext: resolve(
      env.GAPPS_PATCHER_BUILD_CONTEXT ?? defaultBuildContext,
    ),
  };
};

const releaseTag = /^v\d+\.\d+\.\d+(-[0-9A-Za-z][0-9A-Za-z.-]*)?$/;

/**
 * An image published with Rebroid: a release uses its own tag, any other build
 * (dev, or images built from a checkout) uses latest.
 */
const publishedImage = (env: Environment, name: string) => {
  const version = env.REBROID_VERSION?.trim() ?? '';
  const tag = releaseTag.test(version) ? version : 'latest';
  return `ghcr.io/maeek/rebroid/${name}:${tag}`;
};

const egressAdapterSection = (env: Environment) => ({
  image:
    env.EGRESS_ADAPTER_IMAGE?.trim() || publishedImage(env, 'egress-adapter'),
});

const hostAgentsSection = (env: Environment) => ({
  image: publishedImage(env, 'host-agent'),
  // The firewall beside an agent is a role of the image that Rebroid runs from.
  firewallImage: publishedImage(env, 'app'),
});

const defaultLibvirtSocketDir = '/var/run/libvirt';

const libvirtSection = (env: Environment) => {
  // Off unless the operator mounts the host's libvirt socket directory.
  const localHostEnabled = environmentBoolean(
    env.LIBVIRT_LOCAL_HOST_ENABLED,
    false,
  );
  const configured = consoleSocketDirsOf(env.LIBVIRT_CONSOLE_SOCKET_DIRS ?? '');
  // The default applies only with the local host.
  const defaults = localHostEnabled ? [defaultConsoleSocketDir] : [];
  return {
    localHostEnabled,
    socketDir: env.LIBVIRT_SOCKET_DIR?.trim() || defaultLibvirtSocketDir,
    // Where the local host's VNC sockets can be reached.
    consoleSocketDirs: configured.length > 0 ? configured : defaults,
    // What encodes the consoles of the local host's machines as H.264.
    consoleVideo: env.VM_CONSOLE_VIDEO?.trim() || defaultConsoleVideo,
  };
};

const virtualMachinesSection = (env: Environment) => ({
  // Days a machine can be missing from connected hosts before its owner, tags and note are deleted.
  orphanGraceDays: environmentNumber(env.VM_ORPHAN_GRACE_DAYS, 30),
  console: {
    // Viewer sessions that may be open at once: on one machine, for one user and in total.
    maxPerMachine: environmentNumber(env.VM_CONSOLE_MAX_PER_VM, 4),
    maxPerUser: environmentNumber(env.VM_CONSOLE_MAX_PER_USER, 4),
    maxSessions: environmentNumber(env.VM_CONSOLE_MAX_SESSIONS, 64),
    // A console closes after this long without keyboard, pointer or clipboard input, and after this long in all. Null is no limit.
    idleMinutes: environmentNumber(env.VM_CONSOLE_IDLE_MINUTES, null),
    maxHours: environmentNumber(env.VM_CONSOLE_MAX_HOURS, null),
    // Automation connections (one per machine, shared by its leases) that may be open at once, and the pause between an automation's key events.
    maxAutomation: environmentNumber(env.VM_CONSOLE_MAX_AUTOMATION, 32),
    keyPacingMs: environmentNumber(env.VM_CONSOLE_KEY_PACING_MS, 10),
  },
});

const containerWorkspacesSection = (env: Environment) => ({
  // How many workspaces one user may have, running or not. Each keeps a network.
  maxPerUser: environmentNumber(env.CONTAINER_WORKSPACE_MAX_PER_USER, 10),
  // What the running workspaces of one user may take together.
  maxOpen: environmentNumber(env.CONTAINER_WORKSPACE_MAX_OPEN, 3),
  maxCpus: environmentNumber(env.CONTAINER_WORKSPACE_MAX_CPUS, 4),
  maxMemoryMb: environmentNumber(env.CONTAINER_WORKSPACE_MAX_MEMORY_MB, 8_192),
  // A workspace stops after this long without a viewer. 0 is never.
  idleMinutes: environmentNumber(env.CONTAINER_WORKSPACE_IDLE_MINUTES, 60),
  // Workspaces may open connections to the local network, and start without a firewall.
  allowLan: environmentBoolean(env.CONTAINER_WORKSPACE_ALLOW_LAN, false),
});

const ocrSection = (env: Environment) => ({
  baseUrl: env.OCR_SIDECAR_BASE_URL?.replace(/\/$/, '') || '',
  timeoutMs: environmentNumber(env.OCR_TIMEOUT_MS, 15_000),
  maxImageDimension: environmentNumber(env.OCR_MAX_IMAGE_DIMENSION, 1600),
  minConfidence: environmentNumber(env.OCR_MIN_CONFIDENCE, 0.4),
  language: env.OCR_LANGUAGE?.trim() || 'en',
});

const imageWebRestoreCli =
  '/opt/rebroid/web-restore/src/server/persistence/restore/cli.ts';

const imageWebDataDir = '/app/web-data';

const developmentKeyringFile = './data/workflow-secrets/input-keys';

const backupsSection = (env: Environment) => {
  const externalAdbKeysDir = env.EXTERNAL_ADB_KEYS_DIR?.trim();
  const defaultWebRestoreCli = existsSync(imageWebRestoreCli)
    ? imageWebRestoreCli
    : '../web/src/server/persistence/restore/cli.ts';
  const webDataDir = existsSync(imageWebDataDir)
    ? imageWebDataDir
    : '../web/data';
  // The image's entrypoint always sets both, so they differ only when the operator named a file.
  const defaultKeyringPath = resolve(
    env.WORKFLOW_INPUT_ENCRYPTION_KEYS_DEFAULT_FILE?.trim() ||
      developmentKeyringFile,
  );
  const workflowKeyringPath = resolve(
    env.WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE?.trim() || defaultKeyringPath,
  );
  return {
    dir: resolve(env.BACKUPS_DIR?.trim() || './data/backups'),
    // Empty: the external ADB key cannot be backed up or restored.
    externalAdbKeysDir: externalAdbKeysDir ? resolve(externalAdbKeysDir) : '',
    // Empty: volume helpers run the orchestrator container's own image.
    helperImage: env.BACKUP_HELPER_IMAGE?.trim() || '',
    webRestoreCli: resolve(env.WEB_RESTORE_CLI?.trim() || defaultWebRestoreCli),
    // Web's files, which only the offline restore replaces. The image runs
    // web and the orchestrator in one container, so web's defaults apply.
    web: {
      databasePath: resolve(
        env.WEB_DATABASE_PATH?.trim() || join(webDataDir, 'web.sqlite'),
      ),
      deviceIconsDir: resolve(
        env.WEB_DEVICE_ICONS_PATH?.trim() || join(webDataDir, 'device-icons'),
      ),
      mfaKeyPath: resolve(
        env.MFA_ENCRYPTION_KEY_FILE?.trim() ||
          join(webDataDir, 'mfa-encryption-key'),
      ),
    },
    workflowKeyringPath,
    /** The operator keeps the keyring in a file of their own, which a restore must not replace. */
    operatorKeyring: workflowKeyringPath !== defaultKeyringPath,
  };
};
