import { ConflictException } from "@nestjs/common";
import type {
  ExternalDeviceFailure,
  ExternalDeviceTransport,
} from "@rebroid/core/android/android-device";
import { requestAdb } from "./adb-server-socket";
import {
  offlineConnection,
  verificationWindowMs,
  type Attempt,
  type RetiredAttempt,
} from "./external-adb-attempt";
import type { AdbDaemon } from "./external-adb-daemon";

/**
 * Owns attempt, retirement and verified-attachment state. Retiring an attempt
 * aborts its attachment, notifies listeners and releases its transport.
 */
export class ExternalAdbAttemptRegistry {
  private readonly attempts = new Map<string, Attempt>();
  private readonly retired = new Map<string, RetiredAttempt>();
  private readonly verified = new Map<string, Attempt>();
  private readonly verificationListeners = new Set<(id: string) => void>();
  private readonly retirementListeners = new Set<(id: string) => void>();

  get size() {
    return this.attempts.size;
  }

  values() {
    return [...this.attempts.values()];
  }

  get(attemptId: string) {
    return this.attempts.get(attemptId);
  }

  add(attemptId: string, row: Attempt) {
    this.attempts.set(attemptId, row);
  }

  getRetired(attemptId: string) {
    return this.retired.get(attemptId);
  }

  getVerified(attachmentId: string) {
    return this.verified.get(attachmentId);
  }

  hasVerified(attachmentId: string) {
    return this.verified.has(attachmentId);
  }

  isReserved(
    deviceId: string,
    selector: string,
    transport: ExternalDeviceTransport,
  ) {
    return this.values().some(
      (row) =>
        row.deviceId === deviceId ||
        (row.selector === selector && row.transport === transport),
    );
  }

  /** Whether another attempt on the same ADB server already holds the transport. */
  claimedByOther(row: Attempt, transportId: string) {
    return this.values().some(
      (other) =>
        other !== row &&
        other.daemon === row.daemon &&
        other.transportId === transportId,
    );
  }

  current(row: Attempt) {
    return this.attempts.get(row.connection.attemptId!) === row;
  }

  requireAttempt(deviceId: string, attemptId: string) {
    const row = this.attempts.get(attemptId);
    if (
      !row ||
      row.deviceId !== deviceId ||
      row.expires <= Date.now() ||
      row.monitorBy <= Date.now()
    )
      throw new ConflictException("Connection attempt expired.");
    return row;
  }

  requireReady(deviceId: string, attemptId: string) {
    const row = this.requireAttempt(deviceId, attemptId);
    if (
      row.connection.state !== "ready" ||
      !row.connection.attachmentId ||
      !row.daemon?.alive ||
      !row.transportId
    )
      throw new ConflictException("Verified device attachment is unavailable.");
    return row;
  }

  markVerified(row: Attempt, attachmentId: string) {
    this.verified.set(attachmentId, row);
    for (const listener of this.verificationListeners) listener(attachmentId);
  }

  onVerified(listener: (id: string) => void) {
    this.verificationListeners.add(listener);
    return () => this.verificationListeners.delete(listener);
  }

  onRetired(listener: (id: string) => void) {
    this.retirementListeners.add(listener);
    return () => this.retirementListeners.delete(listener);
  }

  lose(row: Attempt, failure: ExternalDeviceFailure) {
    if (!this.current(row)) return;
    const attemptId = row.connection.attemptId!;
    this.attempts.delete(attemptId);
    const attachmentId = row.connection.attachmentId;
    if (attachmentId) this.verified.delete(attachmentId);
    row.retirement?.abort();
    row.client?.close();
    if (attachmentId) {
      for (const listener of this.retirementListeners) listener(attachmentId);
    }
    const retired = this.rememberRetired(row.deviceId, attemptId, failure);
    row.connection = retired.connection;
    row.stop?.();
    if (row.daemon && row.serial && row.close) {
      const { daemon, serial, close } = row;
      retired.cleanup = releaseTcpRelay(daemon, serial, close);
    } else {
      row.close?.();
    }
  }

  rememberRetired(
    deviceId: string,
    attemptId: string,
    failure: ExternalDeviceFailure,
  ) {
    const retired: RetiredAttempt = {
      deviceId,
      expires: Date.now() + verificationWindowMs,
      connection: offlineConnection(attemptId, failure),
    };
    this.retired.set(attemptId, retired);
    return retired;
  }

  expireRetired() {
    for (const [id, attempt] of this.retired)
      if (attempt.expires <= Date.now()) this.retired.delete(id);
  }
}

async function releaseTcpRelay(
  daemon: AdbDaemon,
  serial: string,
  close: () => void,
) {
  if (!daemon.alive) return close();
  try {
    await requestAdb(daemon.socket, [`host:disconnect:${serial}`], "length");
    close();
  } catch {
    // ADB can still retry this local port. Hold it until this daemon exits.
    if (!daemon.alive) return close();
    daemon.child.once("exit", close);
  }
}
