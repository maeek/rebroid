import { externalDeviceChallengePath } from "@rebroid/core/android/android-device";
import { createHash, timingSafeEqual } from "node:crypto";
import { requestAdb } from "./adb-server-socket";
import { desktopModeProbeCommand } from "./desktop-mode";
import type { AdbDaemon } from "./external-adb-daemon";

const trustDigestPattern = /^[a-f0-9]{64}$/;

// The device keeps the secret; the orchestrator stores only its SHA-256 digest.
// Device ids are UUIDs, so the path is safe to place in a shell command.
const externalDeviceTrustPath = (deviceId: string) =>
  `/data/local/tmp/rebroid-trust-${deviceId}`;

export const digestToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/** Runs a shell command on one attached transport; failures read as empty output. */
const transportShell = (
  daemon: AdbDaemon,
  transportId: string | undefined,
  command: string,
) =>
  requestAdb(
    daemon.socket,
    [`host:transport-id:${transportId}`, `shell:${command}`],
    "stream",
  ).catch(() => "");

const endsWithMarker = (output: string, marker: string) =>
  output.trimEnd().endsWith(marker);

export const postVerificationNotification = async (
  daemon: AdbDaemon,
  transportId: string | undefined,
  code: string,
) =>
  endsWithMarker(
    await transportShell(
      daemon,
      transportId,
      `cmd notification post -t 'Rebroid device verification' rebroid-verify 'Enter ${code} in Rebroid' && echo REBROID_NOTIFICATION_SENT`,
    ),
    "REBROID_NOTIFICATION_SENT",
  );

export const readChallenge = async (
  daemon: AdbDaemon,
  transportId: string | undefined,
) =>
  (
    await transportShell(
      daemon,
      transportId,
      `cat ${externalDeviceChallengePath}`,
    )
  ).trim();

export const probeDevice = (
  daemon: AdbDaemon,
  transportId: string | undefined,
) =>
  transportShell(
    daemon,
    transportId,
    `cmd display get-displays | grep -m 1 'Display id 0:'; wm size; ${desktopModeProbeCommand}`,
  );

export const writeTrustToken = async (
  daemon: AdbDaemon,
  transportId: string | undefined,
  deviceId: string,
  token: string,
) =>
  endsWithMarker(
    await transportShell(
      daemon,
      transportId,
      `umask 077 && printf %s ${token} > ${externalDeviceTrustPath(deviceId)} && echo REBROID_TRUST_SAVED`,
    ),
    "REBROID_TRUST_SAVED",
  );

export const removeTrustToken = async (
  daemon: AdbDaemon,
  transportId: string | undefined,
  deviceId: string,
) =>
  endsWithMarker(
    await transportShell(
      daemon,
      transportId,
      `rm -f ${externalDeviceTrustPath(deviceId)} && echo REBROID_TRUST_REMOVED`,
    ),
    "REBROID_TRUST_REMOVED",
  );

/** Compares the device-held trust token with the orchestrator's stored digest. */
export const matchesTrustDigest = async (
  daemon: AdbDaemon,
  transportId: string | undefined,
  deviceId: string,
  digest: string,
) => {
  if (!trustDigestPattern.test(digest) || !daemon.alive) return false;
  const token = (
    await transportShell(
      daemon,
      transportId,
      `cat ${externalDeviceTrustPath(deviceId)} 2>/dev/null`,
    )
  ).trim();
  if (!trustDigestPattern.test(token)) return false;
  return timingSafeEqual(
    Buffer.from(digestToken(token), "hex"),
    Buffer.from(digest, "hex"),
  );
};
