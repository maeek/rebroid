import type {
  DeviceActivityRequest,
  DeviceActivityStart,
} from '@rebroid/core/android/device-activity';
import type {
  DeviceLog,
  DeviceLogRequest,
} from '@rebroid/core/android/device-log';
import type {
  DevicePackageChange,
  DevicePackageChangeKind,
  DevicePackageList,
} from '@rebroid/core/android/device-packages';
import type { ScreenOrientation } from '@rebroid/core/android/screen-orientation';
import type { ScreenUiTree } from '../../workflow-targets/contracts/screen-ports';
import type { ApplicationViewerControlCommand } from './application-viewer-control';
import type { ApplicationProfileMode } from './application-profile-mode';
import type { AndroidApplicationStatus } from './android-application-status';

export const ANDROID_APPS_AUTOMATION = Symbol('ANDROID_APPS_AUTOMATION');

export interface ManagedAutomationApplication {
  id: string;
  name?: string;
  kind?: 'managed';
  ownerUserId: string | null;
  status: AndroidApplicationStatus;
  statusMessage: string | null;
  profileMode: ApplicationProfileMode;
  profileName: string | null;
  containerId: string | null;
  containerName: string;
  networkName: string;
  adbPort: number;
  lastStartedAt: Date | null;
  networkPolicyEnabled: boolean;
  networkPolicyAllowCidrs: string;
  networkPolicyAllowInternet: boolean;
  /** The egress gateway the device's internet goes through; null is Direct. */
  egressGatewayId?: string | null;
}

export interface ExternalAutomationApplication {
  id: string;
  name?: string;
  kind: 'external';
  ownerUserId: string;
  attachmentId: string | null;
  /** The owner lets workflows connect this remembered device without a person present. */
  unattendedConnect?: boolean;
}

interface ExternalAutomationConnection {
  attachmentId: string;
  /** Whether this request made the attachment, so the run should release it. */
  connected: boolean;
}

export type AndroidAutomationApplication =
  ManagedAutomationApplication | ExternalAutomationApplication;

export interface ManagedAutomationTarget extends ManagedAutomationApplication {
  readonly containerStartedAt: string;
}

export type AndroidAutomationTarget =
  | ManagedAutomationTarget
  | (ExternalAutomationApplication & { attachmentId: string });

interface AndroidAutomationNetworkPolicyUpdate {
  networkPolicyEnabled?: boolean;
  networkPolicyAllowCidrs?: string[];
  networkPolicyAllowInternet?: boolean;
}

export interface AndroidAutomationCidrChange {
  operation: 'add' | 'remove';
  cidr: string;
}

interface AndroidAutomationAdbPort {
  getClipboard(
    app: AndroidAutomationApplication,
    signal?: AbortSignal,
  ): Promise<{ text: string; supported: boolean }>;
  setClipboard(
    app: AndroidAutomationApplication,
    text: string,
    signal?: AbortSignal,
  ): Promise<{ text: string; supported: boolean }>;
  tap(
    app: AndroidAutomationApplication,
    x: number,
    y: number,
    signal?: AbortSignal,
  ): Promise<{ executed: boolean }>;
  swipe(
    app: AndroidAutomationApplication,
    input: {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      durationMs: number;
    },
    signal?: AbortSignal,
  ): Promise<{ executed: boolean }>;
  inputText(
    app: AndroidAutomationApplication,
    text: string,
    signal?: AbortSignal,
  ): Promise<{ executed: boolean }>;
  key(
    app: AndroidAutomationApplication,
    key: string,
    signal?: AbortSignal,
  ): Promise<{ executed: boolean }>;
  rotateDisplay(
    app: AndroidAutomationApplication,
    orientation: ScreenOrientation,
    signal?: AbortSignal,
  ): Promise<{ executed: boolean }>;
  shell(
    app: AndroidAutomationApplication,
    command: string,
    timeoutMs: number,
    signal?: AbortSignal,
    deadline?: number,
  ): Promise<{ stdout: string; stderr: string; exitCode: number }>;
  dumpUi(
    app: AndroidAutomationApplication,
    signal?: AbortSignal,
  ): Promise<{
    status: 'available' | 'failed';
    xml?: string;
    error?: string;
    dumpedAt: string;
    diagnostics?: AndroidAutomationUiDumpAttempt;
    attempts?: AndroidAutomationUiDumpAttempt[];
  }>;
  uiText(
    app: AndroidAutomationApplication,
    input: AndroidAutomationUiTextInput,
    signal?: AbortSignal,
  ): Promise<AndroidAutomationUiTextResult>;
  pushFile(
    app: AndroidAutomationApplication,
    path: string,
    contentBase64: string,
    signal?: AbortSignal,
  ): Promise<{ pushed: boolean }>;
  pullFile(
    app: AndroidAutomationApplication,
    path: string,
    signal?: AbortSignal,
  ): Promise<{ path: string; contentBase64: string; sizeBytes: number }>;
  deleteFile(
    app: AndroidAutomationApplication,
    path: string,
    signal?: AbortSignal,
  ): Promise<{ deleted: boolean }>;
  fileExists(
    app: AndroidAutomationApplication,
    path: string,
    signal?: AbortSignal,
  ): Promise<boolean>;
  listFiles(
    app: AndroidAutomationApplication,
    path: string,
    signal?: AbortSignal,
  ): Promise<string[]>;
  screenshot(
    app: AndroidAutomationApplication,
    signal?: AbortSignal,
  ): Promise<{ mimeType: string; dataUrl: string; capturedAt: string }>;
}

export interface AndroidAutomationUiTextInput {
  text: string;
  match: 'exact' | 'contains';
  operation: 'wait' | 'tap';
  timeoutMs: number;
  intervalMs: number;
}

export type AndroidAutomationUiTextResult =
  | { status: 'found'; x: number; y: number }
  | { status: 'not_found' | 'hierarchy_unavailable' | 'tap_outcome_unknown' };

interface AndroidAutomationUiDumpAttempt {
  command: string;
  compressed: boolean;
  durationMs: number;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  xmlBytes: number;
  rawNodeCount: number;
}

interface AndroidAutomationDisplayPort {
  viewerControl(
    app: AndroidAutomationApplication,
    command: ApplicationViewerControlCommand,
    signal?: AbortSignal,
  ): Promise<void>;
}

interface AndroidAutomationNetworkPolicyPort {
  updateNetworkPolicy(
    id: string,
    input: AndroidAutomationNetworkPolicyUpdate,
  ): Promise<ManagedAutomationApplication>;
  changeAllowedCidr(
    id: string,
    change: AndroidAutomationCidrChange,
  ): Promise<ManagedAutomationApplication>;
}

/** An APK of the library, by its id or as the newest one of a package. */
export type LibraryApk = { id: string } | { newestOf: string };

interface AndroidAutomationApkPort<App extends AndroidAutomationApplication> {
  install(
    app: App,
    apk: LibraryApk,
    limits: AndroidOperationLimits,
  ): Promise<AndroidInstalledApk>;
}

export interface AndroidAutomationAdapters {
  adb: AndroidAutomationAdbPort;
  apks: AndroidAutomationApkPort<ManagedAutomationApplication>;
  display: AndroidAutomationDisplayPort;
  networkPolicy: AndroidAutomationNetworkPolicyPort;
}

/** The operations that the broker offers on a connected device. */
export interface AndroidConnectedAdapters {
  adb: Pick<
    AndroidAutomationAdbPort,
    | 'tap'
    | 'swipe'
    | 'inputText'
    | 'key'
    | 'getClipboard'
    | 'setClipboard'
    | 'screenshot'
    | 'dumpUi'
    | 'shell'
    | 'pushFile'
    | 'pullFile'
    | 'deleteFile'
    | 'fileExists'
    | 'listFiles'
  > & {
    listPackages(
      app: AndroidAutomationApplication,
      options: { includeSystem: boolean },
      limits: AndroidOperationLimits,
    ): Promise<DevicePackageList>;
    changePackage(
      app: AndroidAutomationApplication,
      change: DevicePackageChangeKind,
      packageName: string,
      limits: AndroidOperationLimits,
    ): Promise<DevicePackageChange>;
    launchPackage(
      app: AndroidAutomationApplication,
      packageName: string,
      signal?: AbortSignal,
    ): Promise<{ installed: boolean; launched: boolean }>;
    readLog(
      app: AndroidAutomationApplication,
      request: DeviceLogRequest,
      signal?: AbortSignal,
    ): Promise<DeviceLog>;
    startActivity(
      app: AndroidAutomationApplication,
      request: DeviceActivityRequest,
      signal?: AbortSignal,
    ): Promise<DeviceActivityStart>;
  };
  apks: AndroidAutomationApkPort<ExternalAutomationApplication>;
  display: AndroidAutomationDisplayPort;
}

export interface AndroidOperationLimits {
  timeoutMs: number;
  signal?: AbortSignal;
  deadline?: number;
}

export interface AndroidPackageLaunch {
  installed: boolean;
  launched: boolean;
  /** Why the package was not launched. */
  reason: string | null;
  exitCode?: number;
}

/** What only Android has, on every device. */
export interface AndroidControlPort {
  key(key: string, signal?: AbortSignal): Promise<void>;
  viewerControl(
    command: ApplicationViewerControlCommand,
    signal?: AbortSignal,
  ): Promise<void>;
  launchPackage(
    packageName: string,
    limits: AndroidOperationLimits,
  ): Promise<AndroidPackageLaunch>;
  /** Opens a link or starts one activity of an app. */
  startActivity(
    request: DeviceActivityRequest,
    limits: AndroidOperationLimits,
  ): Promise<DeviceActivityStart>;
}

/** The log of Android, without the shell that reads it. */
interface AndroidLogPort {
  read(
    request: DeviceLogRequest,
    limits: AndroidOperationLimits,
  ): Promise<DeviceLog>;
}

/** The apps on a device. */
export interface AndroidAppsPort {
  list(
    options: { includeSystem: boolean },
    limits: AndroidOperationLimits,
  ): Promise<DevicePackageList>;
  /** Installs or updates an app from the APK library of the device's owner. */
  install(
    apk: LibraryApk,
    limits: AndroidOperationLimits,
  ): Promise<AndroidInstalledApk>;
  /** Ends an app and its background work. */
  stop(
    packageName: string,
    limits: AndroidOperationLimits,
  ): Promise<DevicePackageChange>;
  /** Deletes what an app saved, as if it was just installed. */
  clearData(
    packageName: string,
    limits: AndroidOperationLimits,
  ): Promise<DevicePackageChange>;
  uninstall(
    packageName: string,
    limits: AndroidOperationLimits,
  ): Promise<DevicePackageChange>;
}

export interface AndroidInstalledApk {
  apkId: string;
  /** Null when the APK does not say it in a way that Rebroid can read. */
  packageName: string | null;
  fileName: string;
}

export interface AndroidShellPort {
  run(
    command: string,
    limits: AndroidOperationLimits,
  ): Promise<{ stdout: string; stderr: string; exitCode: number }>;
}

interface AndroidFilesPort {
  push(
    path: string,
    contentBase64: string,
    signal?: AbortSignal,
  ): Promise<void>;
  pull(
    path: string,
    signal?: AbortSignal,
  ): Promise<{ path: string; contentBase64: string; sizeBytes: number }>;
  delete(path: string, signal?: AbortSignal): Promise<void>;
  exists(path: string, signal?: AbortSignal): Promise<boolean>;
  list(path: string, signal?: AbortSignal): Promise<string[]>;
}

/** The network of the container that a managed device runs in. */
interface AndroidNetworkPort {
  readonly deviceId: string;
  updatePolicy(update: AndroidAutomationNetworkPolicyUpdate): Promise<void>;
  changeAllowedCidr(change: AndroidAutomationCidrChange): Promise<void>;
  /** Keeps the route that a step set, for the conditions after it. */
  noteEgressGateway(gatewayId: string | null): void;
}

interface AndroidUiPort {
  dump(signal?: AbortSignal): Promise<ScreenUiTree>;
  findText(
    input: AndroidAutomationUiTextInput,
    signal?: AbortSignal,
  ): Promise<AndroidAutomationUiTextResult>;
}

interface AndroidSystemPort {
  rotateDisplay(
    orientation: ScreenOrientation,
    signal?: AbortSignal,
  ): Promise<void>;
}

declare module '../../workflow-targets/contracts/workflow-targets.port' {
  interface TargetAdapters {
    android?: AndroidControlPort;
    androidApps?: AndroidAppsPort;
    shell?: AndroidShellPort;
    files?: AndroidFilesPort;
    network?: AndroidNetworkPort;
    androidUi?: AndroidUiPort;
    deviceLog?: AndroidLogPort;
    androidSystem?: AndroidSystemPort;
  }
}

export interface AndroidAutomationEgressRouteChange {
  /**
   * Runs in the per-app policy gate with the device's current gateway (null
   * for Direct) before the route is saved. A failure leaves the route as it was.
   */
  beforeChange?: (previousGatewayId: string | null) => Promise<void>;
}

export interface AndroidAutomationEgressRoute {
  egressGatewayId: string | null;
  /** `applied` once the device's firewall policy is installed. */
  networkPolicyStatus: string | null;
  networkPolicyMessage: string | null;
}

export interface AndroidAppsAutomationPort {
  get(id: string): Promise<ManagedAutomationApplication>;
  /**
   * Routes a managed device through an egress gateway, or Direct with null,
   * in the per-app policy gate. Callers authorize.
   */
  setEgressRoute(
    id: string,
    gatewayId: string | null,
    change?: AndroidAutomationEgressRouteChange,
  ): Promise<AndroidAutomationEgressRoute>;
  getAutomationDevice?(id: string): Promise<AndroidAutomationApplication>;
  start(
    id: string,
    dto?: {
      profileMode?: ApplicationProfileMode;
      profileName?: string;
      expectedProfile?: {
        profileMode: ApplicationProfileMode;
        profileName: string;
      };
    },
    maxOpenApps?: number,
  ): Promise<ManagedAutomationApplication>;
  connectExternalUnattended?(
    id: string,
    ownerUserId: string,
    limits: { maxOpenDevices?: number; maxSessionSeconds?: number },
    signal: AbortSignal,
  ): Promise<ExternalAutomationConnection>;
  releaseExternalUnattended?(id: string, attachmentId: string): Promise<void>;
  captureAutomationTarget(
    app: AndroidAutomationApplication,
    signal: AbortSignal,
  ): Promise<AndroidAutomationTarget>;
  withAutomationTarget<T>(
    expected: AndroidAutomationTarget,
    signal: AbortSignal | undefined,
    operation: (app: AndroidAutomationApplication) => Promise<T>,
  ): Promise<T>;
  /**
   * Keeps viewers from fitting a managed device to their windows. The hold ends
   * by itself when it is not renewed with the same id for three minutes.
   */
  holdDisplaySize(
    target: ManagedAutomationTarget,
    holdId: string,
  ): Promise<void>;
  releaseDisplaySize(
    target: ManagedAutomationTarget,
    holdId: string,
  ): Promise<void>;
  automationAdapters(canUseInternet: boolean): AndroidAutomationAdapters;
  connectedDeviceAdapters(): AndroidConnectedAdapters;
}
