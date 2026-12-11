import {
  BadRequestException,
  InternalServerErrorException,
} from "@nestjs/common";
import type { ScreenOrientation } from "@rebroid/core/android/screen-orientation";
import type { ViewerCommand } from "@rebroid/core/android/viewer-control";
import { clampDuration } from "./adb-input";
import type { AdbShell } from "./adb-shell";

const KEY_EVENTS: Partial<Record<ViewerCommand, string>> = {
  back: "KEYCODE_BACK",
  home: "KEYCODE_HOME",
  recents: "KEYCODE_APP_SWITCH",
  power: "KEYCODE_POWER",
  wake: "KEYCODE_WAKEUP",
  sleep: "KEYCODE_SLEEP",
  "volume-up": "KEYCODE_VOLUME_UP",
  "volume-down": "KEYCODE_VOLUME_DOWN",
  mute: "KEYCODE_MUTE",
};

const rotationByOrientation: Readonly<Record<ScreenOrientation, string>> = {
  portrait: "0",
  landscape: "1",
  "reverse-portrait": "2",
  "reverse-landscape": "3",
} as const;

export function viewerAction(
  adb: AdbShell,
  udid: string,
  command: ViewerCommand,
) {
  if (command === "rotate") {
    return rotateDisplay(adb, udid);
  }

  if (command === "expand-settings") {
    return adb.shell(udid, ["cmd", "statusbar", "expand-settings"]);
  }

  if (command === "collapse-panels") {
    return adb.shell(udid, ["cmd", "statusbar", "collapse"]);
  }

  const key = KEY_EVENTS[command];
  if (!key) {
    throw new InternalServerErrorException(
      `Unsupported viewer command: ${command}`,
    );
  }

  return adb.shell(udid, ["input", "keyevent", key]);
}

/** Normalizes a caller-provided key name into a validated Android key code. */
export function androidKeyCode(key: string) {
  const normalized =
    typeof key === "string"
      ? key
          .trim()
          .toUpperCase()
          .replace(/^KEYCODE_/, "")
      : "";
  if (!/^[A-Z0-9_]{1,80}$/.test(normalized)) {
    throw new BadRequestException("Invalid Android key code.");
  }
  return `KEYCODE_${normalized}`;
}

export function swipeArgs(input: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  durationMs?: number;
}) {
  return [
    "input",
    "swipe",
    String(input.x1),
    String(input.y1),
    String(input.x2),
    String(input.y2),
    String(clampDuration(input.durationMs, 50, 5_000, 300)),
  ];
}

export async function rotateDisplayTo(
  adb: AdbShell,
  udid: string,
  orientation: ScreenOrientation,
) {
  return setUserRotation(adb, udid, rotationByOrientation[orientation]);
}

async function rotateDisplay(adb: AdbShell, udid: string) {
  let nextRotation: string;

  try {
    const current = await adb.shell(
      udid,
      ["settings", "get", "system", "user_rotation"],
      5_000,
    );
    const currentRotation = Number(current.stdout.trim());
    nextRotation = String(
      Number.isFinite(currentRotation) ? (currentRotation + 1) % 4 : 1,
    );
  } catch {
    // The current rotation is unknown, so start the cycle from landscape.
    nextRotation = "1";
  }

  return setUserRotation(adb, udid, nextRotation);
}

async function setUserRotation(adb: AdbShell, udid: string, rotation: string) {
  await adb.shell(
    udid,
    ["settings", "put", "system", "accelerometer_rotation", "0"],
    5_000,
  );
  return adb.shell(
    udid,
    ["settings", "put", "system", "user_rotation", rotation],
    5_000,
  );
}

export async function getDisplaySize(adb: AdbShell, udid: string) {
  const result = await adb.shell(udid, ["wm", "size"], 5_000);
  const matches = [...result.stdout.matchAll(/(\d+)x(\d+)/g)];
  const match = matches[matches.length - 1];
  if (!match) {
    return null;
  }

  return {
    width: Number(match[1]),
    height: Number(match[2]),
  };
}
