import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { metricRetentionDays } from '@rebroid/core/contracts/metric-values';
import { logLevels } from '@rebroid/core/logging/log-level';
import {
  isConsoleSocketDirList,
  isConsoleVideo,
} from '@rebroid/libvirt-adapter/contracts';
import { redroidContainerProfiles } from './redroid-container-profile';
import { parseWorkspaceSubnets } from './workspace-subnets';

const optionalInteger = (minimum: number, maximum: number) =>
  z.coerce.number().int().min(minimum).max(maximum).optional();

const optionalNumber = (minimum: number, maximum: number) =>
  z.coerce.number().min(minimum).max(maximum).optional();

export const orchestratorEnvironmentSchema = z.object({
  // Every process in the container inherits the environment, web included.
  WORKFLOW_INPUT_ENCRYPTION_KEYS: z
    .string()
    .refine((value) => value.trim() === '', {
      message:
        'is not supported. Put the keyring in a file and name it with WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE',
    })
    .optional(),
  WEB_INTERNAL_URL: z.url({ protocol: /^https?$/ }).optional(),
  EXTERNAL_ADB_BROKER_URL: z.url({ protocol: /^https?$/ }).optional(),
  EXTERNAL_ADB_BROKER_SECRET: z.string().trim().min(32).optional(),
  EXTERNAL_ADB_TCP_ENDPOINTS: z.string().optional(),
  PORT: optionalInteger(1, 65_535),
  ORCHESTRATOR_BIND_HOST: z.union([z.ipv4(), z.ipv6()]).optional(),
  DOCKER_STOPPING_STALE_TIMEOUT_SECONDS: optionalInteger(1, 86_400),
  DOCKER_REQUEST_TIMEOUT_MS: optionalInteger(1, 300_000),
  DOCKER_SLOW_REQUEST_WARNING_MS: optionalInteger(1, 300_000),
  DOCKER_MAX_CONCURRENT_READS: optionalInteger(1, 64),
  DOCKER_LONG_OPERATION_TIMEOUT_MS: optionalInteger(1, 86_400_000),
  DOCKER_MAX_CONCURRENT_LONG_OPERATIONS: optionalInteger(1, 32),
  MAX_CONCURRENT_LIFECYCLE_JOBS: optionalInteger(1, 32),
  REDROID_ADB_PORT: optionalInteger(1, 65_535),
  REDROID_BOOT_TIMEOUT_SECONDS: optionalInteger(1, 3_600),
  REDROID_CONTAINER_PROFILE: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(redroidContainerProfiles))
    .optional(),
  REDROID_COLLECT_BOOT_EVENTS: z.enum(['true', 'false']).optional(),
  REDROID_ADB_TIMEOUT_SECONDS: optionalInteger(1, 3_600),
  REDROID_PROVISIONING_STALE_TIMEOUT_SECONDS: optionalInteger(1, 86_400),
  DEFAULT_INACTIVITY_TIMEOUT_SECONDS: optionalInteger(-1, 86_400),
  // Zero turns the minimum off.
  HOST_DISK_MIN_FREE_GB: optionalInteger(0, 10_000),
  MAX_APK_UPLOAD_SIZE_MB: optionalInteger(1, 512),
  DISPLAY_SIDECAR_PORT: optionalInteger(1, 65_535),
  DISPLAY_SIDECAR_PUBLISHED_HOST_PORT: optionalInteger(0, 65_535),
  OCR_SIDECAR_BASE_URL: z.string().url().optional(),
  OCR_TIMEOUT_MS: optionalInteger(100, 120_000),
  OCR_MAX_IMAGE_DIMENSION: optionalInteger(320, 4096),
  OCR_MIN_CONFIDENCE: optionalNumber(0, 1),
  OCR_LANGUAGE: z.string().trim().min(1).max(16).optional(),
  ENABLE_API_DOCS: z.enum(['true', 'false']).optional(),
  LIBVIRT_LOCAL_HOST_ENABLED: z.enum(['true', 'false']).optional(),
  LIBVIRT_SOCKET_DIR: z
    .string()
    .trim()
    .refine((value) => value === '' || isAbsolute(value), {
      message: 'must be an absolute path',
    })
    .refine((value) => !value.includes('\0'), {
      message: 'must not contain a null byte',
    })
    .optional(),
  LIBVIRT_CONSOLE_SOCKET_DIRS: z
    .string()
    .refine(isConsoleSocketDirList, {
      message:
        'must be a comma-separated list of absolute directories other than /',
    })
    .optional(),
  VM_CONSOLE_VIDEO: z
    .string()
    .trim()
    .refine((value) => value === '' || isConsoleVideo(value), {
      message:
        'must be auto, software, off or a device such as /dev/dri/renderD128',
    })
    .optional(),
  VM_ORPHAN_GRACE_DAYS: optionalInteger(1, 3_650),
  METRICS_RETENTION_DAYS: optionalInteger(1, metricRetentionDays.max),
  VM_CONSOLE_MAX_PER_VM: optionalInteger(1, 1_000),
  VM_CONSOLE_MAX_PER_USER: optionalInteger(1, 1_000),
  VM_CONSOLE_MAX_SESSIONS: optionalInteger(1, 10_000),
  VM_CONSOLE_IDLE_MINUTES: optionalInteger(1, 10_080),
  // A timer cannot hold more than 596 hours.
  VM_CONSOLE_MAX_HOURS: optionalInteger(1, 596),
  VM_CONSOLE_MAX_AUTOMATION: optionalInteger(1, 1_000),
  VM_CONSOLE_KEY_PACING_MS: optionalInteger(0, 1_000),
  STREAM_RELAY_SOCKET: z
    .string()
    .trim()
    .refine((value) => value === '' || isAbsolute(value), {
      message: 'must be an absolute path',
    })
    .optional(),
  CONTAINER_WORKSPACE_SUBNETS: z
    .string()
    .refine((value) => value.trim() === '' || parseWorkspaceSubnets(value), {
      message:
        'must be private IPv4 ranges from /16 to /24, separated by commas',
    })
    .optional(),
  // As many as the networks in a /16.
  CONTAINER_WORKSPACE_MAX_PER_USER: optionalInteger(1, 4_096),
  CONTAINER_WORKSPACE_MAX_OPEN: optionalInteger(1, 1_000),
  CONTAINER_WORKSPACE_MAX_CPUS: optionalInteger(1, 1_024),
  CONTAINER_WORKSPACE_MAX_MEMORY_MB: optionalInteger(512, 16_777_216),
  CONTAINER_WORKSPACE_IDLE_MINUTES: optionalInteger(0, 10_080),
  CONTAINER_WORKSPACE_ALLOW_LAN: z.enum(['true', 'false']).optional(),
  FIREWALL_POLICY_BOOTSTRAP: z.enum(['true', 'false']).optional(),
  GAPPS_PATCHER_IMAGE: z.string().min(1).optional(),
  GAPPS_PATCHER_BUILD_CONTEXT: z.string().min(1).optional(),
  EGRESS_ADAPTER_IMAGE: z.string().min(1).optional(),
  EGRESS_EXIT_IP_URL: z.url({ protocol: /^https?$/ }).optional(),
  BACKUP_HELPER_IMAGE: z.string().optional(),
  BACKUPS_DIR: z.string().optional(),
  EXTERNAL_ADB_KEYS_DIR: z.string().optional(),
  WEB_RESTORE_CLI: z.string().optional(),
  REBROID_VERSION: z.string().max(200).optional(),
  REBROID_LOG_LEVEL: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(logLevels))
    .optional(),
  DISPLAY_WEBRTC_UDP_PORT: optionalInteger(1, 65_535),
});
