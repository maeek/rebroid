import { ConflictException, type Logger } from "@nestjs/common";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import type { AdbTransport } from "./adb-inventory";
import { openAttachmentAdbClient } from "./attachment-adb-client";
import {
  describeDesktopMode,
  parseDeviceProfile,
  parseDisplayCapabilities,
} from "./desktop-mode";
import { parsePrimaryDisplaySize } from "./display-size";
import type { ExternalAdbAttemptRegistry } from "./external-adb-attempt-registry";
import { verificationWindowMs, type Attempt } from "./external-adb-attempt";
import type { AdbDaemon } from "./external-adb-daemon";
import {
  digestToken,
  matchesTrustDigest,
  postVerificationNotification,
  probeDevice,
  readChallenge,
  removeTrustToken,
  writeTrustToken,
} from "./external-adb-device-shell";

export type VerificationProof =
  "physical" | "challenge" | "android_prompt" | "phone_code" | "trusted";

export interface AttemptInventory {
  read(daemon: AdbDaemon): Promise<AdbTransport[]>;
  apply(row: Attempt, inventory: AdbTransport[]): void;
}

/**
 * Proves that the operator controls an admitted device, then opens its
 * attachment ADB client and marks it verified. Also manages device trust.
 */
export class ExternalAdbVerifier {
  private readonly clientPorts = new Set<number>();

  constructor(
    private readonly attempts: ExternalAdbAttemptRegistry,
    private readonly inventory: AttemptInventory,
    private readonly logger: Logger,
  ) {}

  async verify(
    deviceId: string,
    attemptId: string,
    proof: VerificationProof,
    code?: string,
    trustDigest?: string,
  ) {
    const row = this.attempts.requireAttempt(deviceId, attemptId);
    const daemon = row.daemon;
    if (!daemon?.alive || !row.transportId)
      throw new ConflictException("Android transport is unavailable.");
    this.inventory.apply(row, await this.inventory.read(daemon));
    if (row.connection.state === "ready") return row.connection;
    // A remembered device also skips the USB replug that proves physical access.
    const trustable =
      proof === "trusted" && row.connection.state === "awaiting_usb_replug";
    if (row.connection.state !== "awaiting_verification" && !trustable)
      throw new ConflictException("Android transport is unavailable.");
    if (proof === "trusted") await this.acceptTrust(row, daemon, trustDigest);
    if (row.transport === "tcp" && proof === "phone_code" && !code) {
      await this.sendPhoneCode(row, daemon);
      return row.connection;
    }
    const verified = await this.checkProof(row, daemon, proof, code);
    if (!verified || !this.attempts.current(row) || !daemon.alive)
      throw new ConflictException("Device verification did not match.");
    return this.completeVerification(row, daemon);
  }

  private async acceptTrust(
    row: Attempt,
    daemon: AdbDaemon,
    trustDigest: string | undefined,
  ) {
    if (
      !trustDigest ||
      !(await matchesTrustDigest(
        daemon,
        row.transportId,
        row.deviceId,
        trustDigest,
      ))
    )
      throw new ConflictException("Device verification did not match.");
    if (!this.attempts.current(row) || !row.transportId)
      throw new ConflictException("Device disconnected during verification.");
    row.trusted = true;
    row.usbReplug = undefined;
    row.connection = { ...row.connection, state: "awaiting_verification" };
  }

  private async sendPhoneCode(row: Attempt, daemon: AdbDaemon) {
    // Delivery and its acknowledgement can arrive independently. Keep the
    // same attempt-bound proof and guess budget across notification retries.
    if (!row.phoneProof) {
      row.phoneProof = {
        code: randomInt(1_000_000).toString().padStart(6, "0"),
        remaining: 5,
      };
      // Give the operator the full entry window from the first notification request.
      row.expires = Date.now() + verificationWindowMs;
    }
    const delivered = await postVerificationNotification(
      daemon,
      row.transportId,
      row.phoneProof.code,
    );
    if (!delivered || !this.attempts.current(row))
      throw new ConflictException(
        "Could not confirm verification notification delivery.",
      );
  }

  private async checkProof(
    row: Attempt,
    daemon: AdbDaemon,
    proof: VerificationProof,
    code: string | undefined,
  ) {
    switch (proof) {
      case "physical":
        return (
          row.transport === "usb" &&
          (row.sawUnauthorized || row.sawUsbReplug === true)
        );
      case "android_prompt":
        return row.transport === "tcp" && row.sawUnauthorized;
      case "trusted":
        return row.trusted === true;
      case "phone_code":
        return row.transport === "tcp" && this.consumePhoneCode(row, code);
      case "challenge":
        return (
          row.transport === "tcp" &&
          (await readChallenge(daemon, row.transportId)) === row.challenge
        );
    }
  }

  private consumePhoneCode(row: Attempt, code: string | undefined) {
    if (!row.phoneProof || row.phoneProof.remaining <= 0) return false;
    row.phoneProof.remaining -= 1;
    const verified = row.phoneProof.code === code;
    if (!verified && !row.phoneProof.remaining)
      this.attempts.lose(row, "verification_required");
    return verified;
  }

  private async completeVerification(row: Attempt, daemon: AdbDaemon) {
    const deviceProbe = await probeDevice(daemon, row.transportId);
    const displaySize = parsePrimaryDisplaySize(deviceProbe);
    const displays = parseDisplayCapabilities(deviceProbe);
    const profile = parseDeviceProfile(deviceProbe);
    this.logger.log(`Verified device: ${describeDesktopMode(deviceProbe)}`);
    this.inventory.apply(row, await this.inventory.read(daemon));
    if (
      !this.attempts.current(row) ||
      row.connection.state !== "awaiting_verification"
    ) {
      throw new ConflictException("Device disconnected during verification.");
    }
    const client = await openAttachmentAdbClient(
      daemon.socket,
      this.clientPorts,
    );
    if (
      !this.attempts.current(row) ||
      !daemon.alive ||
      row.connection.state !== "awaiting_verification"
    ) {
      client.close();
      throw new ConflictException("Device disconnected during verification.");
    }
    row.client = client;
    row.retirement = new AbortController();
    // A verified attachment lasts while the orchestrator keeps observing it (monitorBy). The
    // orchestrator's inactivity and quota policy ends sessions, not a fixed deadline here.
    row.expires = Number.POSITIVE_INFINITY;
    const attachmentId = randomUUID();
    row.connection = {
      ...row.connection,
      state: "ready",
      attachmentId,
      ...(displaySize && { displaySize }),
      ...displays,
      ...(profile && { profile }),
    };
    this.attempts.markVerified(row, attachmentId);
    return row.connection;
  }

  /** Writes a new device-held secret for a verified attachment and returns its digest. */
  async trust(deviceId: string, attemptId: string) {
    const row = this.attempts.requireReady(deviceId, attemptId);
    const token = randomBytes(32).toString("hex");
    const saved = await writeTrustToken(
      row.daemon!,
      row.transportId,
      deviceId,
      token,
    );
    if (!saved || !this.attempts.current(row))
      throw new ConflictException("Could not save the device trust.");
    return { digest: digestToken(token) };
  }

  /** Removes the device-held secret while the device is still attached. */
  async untrust(deviceId: string, attemptId: string) {
    const row = this.attempts.requireReady(deviceId, attemptId);
    return {
      removed: await removeTrustToken(row.daemon!, row.transportId, deviceId),
    };
  }
}
