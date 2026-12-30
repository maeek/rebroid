import type { DisplaySessionStatus } from "@rebroid/core/android/display-session-status";
import type { DisplaySession as PublicDisplaySession } from "@rebroid/core/contracts/android-runtime";
import type {
  KeyboardControlPayload,
  ScrollControlPayload,
  TouchControlPayload,
} from "../shared/display-control.types";

export interface DisplaySession {
  id: string;
  appId?: string;
  runtimeId?: string;
  udid: string;
  ownerUserId?: string;
  surfaceId: string;
  surfaceKind: "main" | "virtual";
  displayName: string;
  displayId?: number;
  newDisplay?: DisplayNewDisplayConfig;
  status: DisplaySessionStatus;
  createdAt: string;
  lastActivityAt: number;
  expiresAt: number;
  maxExpiresAt: number;
  capabilities: string[];
}

/** The room a viewer has for the screen, in CSS pixels. */
export interface ViewerArea {
  width: number;
  height: number;
  pixelRatio: number;
}

export type DisplayNewDisplayConfig = NonNullable<
  PublicDisplaySession["newDisplay"]
>;

export type DisplayControlRequest =
  | { id?: string; type: "action"; command?: string }
  | ({ id?: string; type: "keyboard" } & KeyboardControlPayload)
  | ({ id?: string; type: "touch" } & TouchControlPayload)
  | ({ id?: string; type: "scroll" } & ScrollControlPayload)
  | { id?: string; type: "clipboard"; text?: string; paste?: boolean }
  | { id?: string; type: "display-size"; area: ViewerArea | null };
