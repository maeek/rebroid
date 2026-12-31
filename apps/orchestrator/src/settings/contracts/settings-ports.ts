/**
 * Narrow views of the orchestrator settings document. Other modules depend on
 * these ports instead of the whole settings store.
 */

import type {
  ExternalAdbTcpPolicy,
  ExternalDeviceTrustPolicy,
} from '@rebroid/core/android/android-device';
import type { DockerCleanUpSettings } from '@rebroid/core/contracts/docker-clean-up';
import type { MetricSettings } from '@rebroid/core/contracts/metrics';
import type { RemoteDesktopSettings } from '@rebroid/core/contracts/remote-desktops';
import type { StorageSettings } from '@rebroid/core/contracts/storage';
import type { DockerOperationLimits } from '../../docker/contracts/docker-operation-limits';
import type {
  AdjustableLogService,
  LogLevel,
} from '@rebroid/core/logging/log-level';

interface OptionalServiceSettings {
  endpoint: string | null;
  timeoutMs: number;
}

export interface OcrServiceSettings extends OptionalServiceSettings {
  maxImageDimension: number;
  minConfidence: number;
  language: string;
}

export interface OcrServiceSettingsReader {
  readOcrServiceSettings(): Promise<OcrServiceSettings>;
}

export const OCR_SERVICE_SETTINGS = Symbol('OCR_SERVICE_SETTINGS');

export interface FirewallServiceSettingsReader {
  readFirewallServiceSettings(): Promise<OptionalServiceSettings>;
}

export const FIREWALL_SERVICE_SETTINGS = Symbol('FIREWALL_SERVICE_SETTINGS');

/** Normalises a settings section that another module owns. */
export interface SettingsSectionCodec<T> {
  defaults(): T;
  normalize(value: unknown, defaults: T): T;
}

/** Typed access to one owned section of the persisted settings document. */
export interface PersistedSettingsSection<T> {
  defaults(): T;
  subscribeWithCurrent(
    listener: (value: T, initial: boolean) => void,
  ): Promise<() => void>;
  update(update: (current: T) => T): Promise<T>;
}

/**
 * The usage setup the initial administrator completes once on a fresh install. A settings document stored
 * without it is from an upgrade or an older backup and reads as `done`.
 */
export interface UsageSetupSettings {
  status: 'pending' | 'done';
  completedAt: string | null;
  completedBy: string | null;
}

/** The feature flags and the usage setup, written together so applying the setup is one operation. */
export interface FeatureSettingsSection<T> {
  flags: T;
  setup: UsageSetupSettings;
}

/**
 * Storage for the persisted feature flag and setup sections. The feature flags
 * module attaches its codec once, before it reads or writes them.
 */
export interface FeatureFlagSettingsStorage {
  attachFeatureFlags<T>(
    codec: SettingsSectionCodec<T>,
  ): PersistedSettingsSection<FeatureSettingsSection<T>>;
}

export const FEATURE_FLAG_SETTINGS = Symbol('FEATURE_FLAG_SETTINGS');

/** The settings external devices read and the policies administrators change. */
export interface ExternalDeviceSettings {
  readExternalAdbTcpPolicy(): Promise<ExternalAdbTcpPolicy | undefined>;
  updateExternalAdbTcpPolicy(
    revision: number,
    endpoints: string[],
  ): Promise<ExternalAdbTcpPolicy>;
  readExternalDeviceTrustPolicy(): Promise<
    ExternalDeviceTrustPolicy | undefined
  >;
  updateExternalDeviceTrustPolicy(
    policy: ExternalDeviceTrustPolicy,
  ): Promise<ExternalDeviceTrustPolicy>;
  /** The inactivity limit that also ends idle external attachments. */
  getSettings(): Promise<{ defaultInactivityTimeoutSeconds: number }>;
}

export const EXTERNAL_DEVICE_SETTINGS = Symbol('EXTERNAL_DEVICE_SETTINGS');

/** Persisted Docker operation limits. `undefined` restores the configured defaults. */
export interface DockerOperationLimitSettings {
  subscribeDockerOperationLimits(
    listener: (limits: DockerOperationLimits | undefined) => void,
  ): Promise<() => void>;
  updateDockerOperationLimits(limits: DockerOperationLimits): Promise<void>;
}

export const DOCKER_OPERATION_LIMIT_SETTINGS = Symbol(
  'DOCKER_OPERATION_LIMIT_SETTINGS',
);

/** The registry that completes short container image references. */
export interface ContainerImageRegistrySettings {
  getSettings(): Promise<{ dockerImageRegistry: string | null }>;
}

export const CONTAINER_IMAGE_REGISTRY_SETTINGS = Symbol(
  'CONTAINER_IMAGE_REGISTRY_SETTINGS',
);

/** Each service's saved level; a service without one runs at its startup level. */
export type SavedLogLevels = Partial<Record<AdjustableLogService, LogLevel>>;

export interface LogLevelSettings {
  subscribeLogLevels(
    listener: (levels: SavedLogLevels) => void,
  ): Promise<() => void>;
  /** Saves the given services' levels and keeps the others. */
  updateLogLevels(levels: SavedLogLevels): Promise<void>;
}

/** How the hosts measure themselves. `undefined` leaves each host as it was started. */
export interface MetricSettingsStorage {
  subscribeMetricSettings(
    listener: (settings: MetricSettings | undefined) => void,
  ): Promise<() => void>;
  updateMetricSettings(settings: MetricSettings): Promise<void>;
}

export const METRIC_SETTINGS_STORAGE = Symbol('METRIC_SETTINGS_STORAGE');

/** The free space that new work must leave. `undefined` follows the deployment. */
export interface StorageSettingsStorage {
  subscribeStorageSettings(
    listener: (settings: StorageSettings | undefined) => void,
  ): Promise<() => void>;
  updateStorageSettings(settings: StorageSettings): Promise<void>;
}

export const STORAGE_SETTINGS_STORAGE = Symbol('STORAGE_SETTINGS_STORAGE');

/** What administrators decide for remote desktops. */
export interface RemoteDesktopSettingsStorage {
  readRemoteDesktopSettings(): Promise<RemoteDesktopSettings>;
  updateRemoteDesktopSettings(
    settings: RemoteDesktopSettings,
  ): Promise<RemoteDesktopSettings>;
}

export const REMOTE_DESKTOP_SETTINGS = Symbol('REMOTE_DESKTOP_SETTINGS');

/** What a clean-up of Docker removes. `undefined` until an administrator chooses. */
export interface DockerCleanUpSettingsStorage {
  subscribeDockerCleanUpSettings(
    listener: (settings: DockerCleanUpSettings | undefined) => void,
  ): Promise<() => void>;
  updateDockerCleanUpSettings(settings: DockerCleanUpSettings): Promise<void>;
}

export const DOCKER_CLEAN_UP_SETTINGS_STORAGE = Symbol(
  'DOCKER_CLEAN_UP_SETTINGS_STORAGE',
);

export const LOG_LEVEL_SETTINGS = Symbol('LOG_LEVEL_SETTINGS');
