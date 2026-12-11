import type {
  ExternalDeviceConnection,
  ExternalDeviceFailure,
} from "@rebroid/core/android/android-device";
import type { AdbTransport } from "./adb-inventory";
import type { Attempt } from "./external-adb-attempt";

export interface InventoryMatchContext {
  /** Whether a USB transport is the one this attempt selected. */
  selectsUsb(target: AdbTransport): boolean;
  /** Whether another attempt on the same ADB server holds the transport. */
  claimedByOther(transportId: string): boolean;
}

type ReplugOutcome = "wait" | "lose" | "continue";

/**
 * Applies an ADB inventory snapshot to an admitted attempt. Returns the
 * failure that retires the attempt, or undefined after updating it in place.
 */
export function matchAttemptInventory(
  row: Attempt,
  inventory: AdbTransport[],
  context: InventoryMatchContext,
): ExternalDeviceFailure | undefined {
  const target = selectTarget(row, inventory, context);
  const replug = observeUsbReplug(row, inventory, target);
  if (replug === "wait") return undefined;
  if (replug === "lose") return "transport_unavailable";
  if (!target && !row.transportId && row.transport === "tcp") return undefined;
  if (!target || (row.transportId && row.transportId !== target.id))
    return "transport_unavailable";
  if (targetIsUnusable(row, inventory, target, context))
    return "transport_unavailable";
  row.transportId = target.id;
  row.sawUnauthorized ||= target.state === "unauthorized";
  row.connection = {
    ...row.connection,
    state: nextConnectionState(row, target),
    observedAt: new Date().toISOString(),
  };
  return undefined;
}

function selectTarget(
  row: Attempt,
  inventory: AdbTransport[],
  context: InventoryMatchContext,
) {
  const candidates = inventory.filter((target) =>
    row.transport === "tcp"
      ? target.serial === row.serial && !target.usbPath
      : context.selectsUsb(target),
  );
  return candidates.length === 1 ? candidates[0] : undefined;
}

/** Tracks the unplug and return that proves physical access to a USB device. */
function observeUsbReplug(
  row: Attempt,
  inventory: AdbTransport[],
  target: AdbTransport | undefined,
): ReplugOutcome {
  const replug = row.usbReplug;
  if (!replug) return "continue";
  const onPort = inventory.filter((device) => device.usbPath === replug.port);
  if (onPort.length === 0) {
    replug.unplugged = true;
    return "wait";
  }
  if (!target || onPort.length !== 1) return "lose";
  if (target.id === replug.transportId)
    return replug.unplugged ? "lose" : "wait";
  if (!replug.unplugged) return "lose";
  row.sawUsbReplug = true;
  row.usbReplug = undefined;
  row.transportId = undefined;
  return "continue";
}

function targetIsUnusable(
  row: Attempt,
  inventory: AdbTransport[],
  target: AdbTransport,
  context: InventoryMatchContext,
) {
  if (inventory.some((item) => item.id === target.id && item !== target))
    return true;
  if (context.claimedByOther(target.id)) return true;
  if (row.connection.state === "ready" && target.state !== "device")
    return true;
  return (
    target.state === "offline" &&
    !!row.transportId &&
    row.connection.state !== "connecting"
  );
}

function nextConnectionState(
  row: Attempt,
  target: AdbTransport,
): ExternalDeviceConnection["state"] {
  if (target.state === "unauthorized") return "awaiting_android_approval";
  if (target.state !== "device") return "connecting";
  if (row.connection.state === "ready") return "ready";
  if (
    row.transport === "usb" &&
    target.usbPath &&
    !row.sawUnauthorized &&
    !row.sawUsbReplug &&
    !row.trusted
  ) {
    row.usbReplug = {
      port: target.usbPath,
      transportId: target.id,
      unplugged: false,
    };
    return "awaiting_usb_replug";
  }
  return "awaiting_verification";
}
