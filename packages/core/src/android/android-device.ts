export const managedAndroidDeviceKind = "managed";

export const managedAndroidDeviceOperations = [
  "configure",
  "clone",
  "start",
  "stop",
  "recreate",
  "remove",
  "profiles",
  "viewer",
  "files",
  "network-policy",
] as const;

export type ManagedAndroidDeviceKind = typeof managedAndroidDeviceKind;
export type ManagedAndroidDeviceOperation =
  (typeof managedAndroidDeviceOperations)[number];

export const externalDeviceTransports = ["usb", "tcp"] as const;
export const externalDeviceStates = [
  "disconnected",
  "connecting",
  "awaiting_android_approval",
  "awaiting_usb_replug",
  "awaiting_verification",
  "ready",
  "offline",
] as const;
export const externalDeviceFailures = [
  "transport_unavailable",
  "verification_required",
  "attempt_expired",
  "broker_unavailable",
] as const;

export type ExternalDeviceTransport = (typeof externalDeviceTransports)[number];
export type ExternalDeviceState = (typeof externalDeviceStates)[number];
export type ExternalDeviceFailure = (typeof externalDeviceFailures)[number];

export const externalAdbTcpCheckStatuses = [
  "reachable",
  "not_allowed",
  "network_blocked",
  "refused",
  "timed_out",
  "unreachable",
] as const;
export type ExternalAdbTcpCheckStatus =
  (typeof externalAdbTcpCheckStatuses)[number];

export type ExternalWirelessPairing =
  | { method: "code"; endpoint: string; password: string }
  | { method: "qr"; service: string; password: string };

export const externalWirelessPairingStatuses = [
  "waiting",
  "paired",
  "not_allowed",
  "network_blocked",
  "failed",
  "busy",
  "discovery_unavailable",
] as const;

export interface ExternalWirelessPairingResult {
  status: (typeof externalWirelessPairingStatuses)[number];
  pairingEndpoint?: string;
  connectionEndpoint?: string;
}

export function isExternalWirelessPairing(
  value: unknown,
): value is ExternalWirelessPairing {
  if (
    !value ||
    typeof value !== "object" ||
    Object.keys(value).length !== 3 ||
    !("password" in value) ||
    typeof value.password !== "string" ||
    !("method" in value)
  )
    return false;
  if (value.method === "code")
    return (
      "endpoint" in value &&
      typeof value.endpoint === "string" &&
      isExternalAdbTcpEndpoint(value.endpoint) &&
      /^[0-9]{6}$/.test(value.password)
    );
  return (
    value.method === "qr" &&
    "service" in value &&
    typeof value.service === "string" &&
    /^studio-[0-9a-f]{24}$/.test(value.service) &&
    /^[0-9a-f]{32}$/.test(value.password)
  );
}

export const maxExternalAdbTcpEndpoints = 128;
export interface ExternalAdbTcpPolicy {
  revision: number;
  endpoints: string[];
}

/** Days a remembered device skips verification. `null` means it does not expire. */
export const externalDeviceTrustDurations = [7, 30, 90, 365] as const;
export type ExternalDeviceTrustDuration =
  (typeof externalDeviceTrustDurations)[number];
export interface ExternalDeviceTrustPolicy {
  enabled: boolean;
  days: ExternalDeviceTrustDuration | null;
}
export const defaultExternalDeviceTrustPolicy: ExternalDeviceTrustPolicy = {
  enabled: true,
  days: 30,
};
export const isExternalDeviceTrustPolicy = (
  value: unknown,
): value is ExternalDeviceTrustPolicy => {
  if (!value || typeof value !== "object") return false;
  const { enabled, days } = value as Record<string, unknown>;
  return (
    typeof enabled === "boolean" &&
    (days === null ||
      externalDeviceTrustDurations.includes(
        days as ExternalDeviceTrustDuration,
      )) &&
    Object.keys(value).every((key) => key === "enabled" || key === "days")
  );
};

/** Desktop experiences a verified device can run on a headless virtual display. */
export const externalDesktopModes = ["samsung-dex"] as const;
export type ExternalDesktopMode = (typeof externalDesktopModes)[number];

/** Extra displays a device can open besides its phone screen. */
export const externalExtraDisplays = ["samsung-dex", "second"] as const;
export type ExternalExtraDisplay = (typeof externalExtraDisplays)[number];

/** Displays a viewer can show: the phone screen, Samsung DeX or a second display. */
export const externalViewerDisplays = ["phone", "dex", "second"] as const;
export type ExternalViewerDisplay = (typeof externalViewerDisplays)[number];

/** The first Android version that offers its desktop on a second display. */
const DESKTOP_MODE_SDK = 37;

/** Whether the second display of a device can show the desktop of Android. */
export const offersAndroidDesktop = (device: {
  virtualDisplays?: boolean;
  profile?: { sdk: string };
}) =>
  device.virtualDisplays === true &&
  Number(device.profile?.sdk) >= DESKTOP_MODE_SDK;

/**
 * What a device reported the last time it was verified. It is kept while the
 * device is disconnected, so the console can describe the device.
 */
export interface ExternalDeviceProfile {
  manufacturer: string;
  model: string;
  androidRelease: string;
  /** Android API level, such as "36". */
  sdk: string;
  /** Samsung's One UI version code, such as "80500" for One UI 8.5. */
  oneUi?: string;
  extraDisplay?: ExternalExtraDisplay;
}

export interface ExternalDeviceConnection {
  displaySize?: { width: number; height: number };
  profile?: ExternalDeviceProfile;
  desktopMode?: ExternalDesktopMode;
  /** The device can show a second display created by scrcpy (Android 10 or later). */
  virtualDisplays?: boolean;
  state: ExternalDeviceState;
  failure: ExternalDeviceFailure | null;
  attemptId: string | null;
  attachmentId: string | null;
  observedAt: string | null;
}

export const externalDeviceChallengePath =
  "/data/local/tmp/rebroid-enrollment-challenge";

export const externalDeviceVerificationProofs = [
  "physical",
  "challenge",
  "android_prompt",
  "phone_code",
] as const;
export type ExternalDeviceVerificationProof =
  (typeof externalDeviceVerificationProofs)[number];

export type ExternalAutomationOperation =
  | { operation: "tap"; x: number; y: number }
  | {
      operation: "swipe";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      durationMs: number;
    }
  | { operation: "text" | "writeClipboard"; text: string }
  | { operation: "key"; key: string }
  | { operation: "launch"; packageName: string }
  | { operation: "viewer"; command: import("./viewer-control").ViewerCommand }
  | ({
      operation: "readLog";
    } & import("./device-log").DeviceLogRequest)
  | {
      operation: "startActivity";
      request: import("./device-activity").DeviceActivityRequest;
    }
  | { operation: "listPackages"; includeSystem: boolean; timeoutMs: number }
  | {
      operation: "changePackage";
      change: import("./device-packages").DevicePackageChangeKind;
      packageName: string;
      timeoutMs: number;
    }
  | { operation: "shell"; command: string; timeoutMs: number }
  | { operation: "pushFile"; path: string; contentBase64: string }
  | {
      operation: "pullFile" | "deleteFile" | "fileExists" | "listFiles";
      path: string;
    }
  | { operation: "readClipboard" | "dumpUi" };

/** Longer than the command itself, so that what Android said about it arrives. */
const answerMarginMs = 1_500;
const fileOperationLimits: Partial<
  Record<ExternalAutomationOperation["operation"], number>
> = {
  pushFile: 32_000,
  pullFile: 17_000,
  deleteFile: 12_000,
  listFiles: 12_000,
};

/** When the broker gives an operation up. Who asked waits a little longer for its answer. */
export const externalOperationLimitMs = (
  operation: ExternalAutomationOperation | { timeoutMs: number },
) => {
  if ("timeoutMs" in operation) return operation.timeoutMs + answerMarginMs;
  return fileOperationLimits[operation.operation] ?? 7_500;
};

/** An APK that the orchestrator sends to the broker for a connected device. */
export const externalApkUpload = {
  contentType: "application/vnd.android.package-archive",
  /** The highest limit that an administrator can set for the library. */
  maxBytes: 512 * 1024 * 1024,
  maxMs: 600_000,
} as const;

export function isExternalAdbTcpEndpoint(endpoint: string) {
  const match =
    /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3}):([1-9]\d{0,4})$/.exec(
      endpoint,
    );
  if (!match || match[0] !== endpoint) return false;
  const [a, b, c, , port] = match.slice(1).map(Number);
  if (
    match
      .slice(1, 5)
      .some((value) => String(Number(value)) !== value || Number(value) > 255)
  ) {
    return false;
  }
  return (
    port <= 65535 &&
    a > 0 &&
    a < 224 &&
    a !== 127 &&
    !(a === 169 && b === 254) &&
    !(a === 100 && b === 100 && c === 100)
  );
}

function ipv4Number(address: string) {
  const octets = address.split(".");
  if (
    octets.length !== 4 ||
    octets.some((octet) => {
      const value = Number(octet);
      return (
        !Number.isInteger(value) ||
        value < 0 ||
        value > 255 ||
        String(value) !== octet
      );
    })
  )
    return undefined;
  return octets.reduce((value, octet) => value * 256 + Number(octet), 0);
}

function parseExternalAdbTcpNetwork(entry: string) {
  const [address, prefix, extra] = entry.split("/");
  const length = Number(prefix);
  if (
    extra !== undefined ||
    String(length) !== prefix ||
    !Number.isInteger(length) ||
    length < 0 ||
    length > 32
  )
    return;
  const first = ipv4Number(address);
  const size = 2 ** (32 - length);
  if (first === undefined || first % size !== 0) return;
  return { first, size };
}

export function isExternalAdbTcpNetwork(entry: string) {
  return parseExternalAdbTcpNetwork(entry) !== undefined;
}

export function isExternalAdbTcpAllowlistEntry(entry: string) {
  return isExternalAdbTcpEndpoint(entry) || isExternalAdbTcpNetwork(entry);
}

export function createExternalAdbTcpAllowlist(entries: Iterable<string>) {
  const exact = new Set<string>();
  const networks: { first: number; size: number }[] = [];
  for (const entry of entries) {
    if (isExternalAdbTcpEndpoint(entry)) exact.add(entry);
    else {
      const network = parseExternalAdbTcpNetwork(entry);
      if (network) networks.push(network);
    }
  }
  return (endpoint: string) => {
    if (!isExternalAdbTcpEndpoint(endpoint)) return false;
    if (exact.has(endpoint)) return true;
    const address = ipv4Number(endpoint.split(":")[0]);
    return (
      address !== undefined &&
      networks.some(
        ({ first, size }) => address >= first && address < first + size,
      )
    );
  };
}
