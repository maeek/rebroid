import type {
  ExternalDeviceConnection,
  ExternalDeviceFailure,
  ExternalDeviceTransport,
} from "@rebroid/core/android/android-device";
import type { openAttachmentAdbClient } from "./attachment-adb-client";
import type { AdbDaemon } from "./external-adb-daemon";

export const verificationWindowMs = 120_000;
export const observationWindowMs = 60_000;

export interface RetiredAttempt {
  deviceId: string;
  expires: number;
  connection: ExternalDeviceConnection;
  cleanup?: Promise<void>;
}

/** One broker-side attachment attempt, from reservation through verification. */
export interface Attempt {
  deviceId: string;
  transport: ExternalDeviceTransport;
  selector: string;
  expires: number;
  monitorBy: number;
  connection: ExternalDeviceConnection;
  challenge: string;
  sawUnauthorized: boolean;
  phoneProof?: { code: string; remaining: number };
  usbReplug?: { port: string; transportId: string; unplugged: boolean };
  sawUsbReplug?: boolean;
  trusted?: boolean;
  daemon?: AdbDaemon;
  serial?: string;
  transportId?: string;
  stop?: () => void;
  close?: () => void;
  client?: Awaited<ReturnType<typeof openAttachmentAdbClient>>;
  retirement?: AbortController;
}

export const offlineConnection = (
  attemptId: string,
  failure: ExternalDeviceFailure,
): ExternalDeviceConnection => ({
  state: "offline",
  failure,
  attemptId,
  attachmentId: null,
  observedAt: new Date().toISOString(),
});
