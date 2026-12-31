import {
  ConflictException,
  Injectable,
  Logger,
  OnModuleDestroy,
} from "@nestjs/common";
import { AdbService } from "../adb/adb.service";
import { ScrcpyService } from "../scrcpy/scrcpy.service";
import { settleInBackground } from "../shared/fault-isolation";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import {
  fitDisplayScript,
  parseConfiguredDisplay,
  readDisplayScript,
  restoreDisplayScript,
} from "./device-display-size";
import { fitDisplay } from "./display-fit";
import { DisplaySessionService } from "./display-session.service";
import type {
  DisplayNewDisplayConfig,
  DisplaySession,
  ViewerArea,
} from "./display.types";

/** Covers a page reload and a short loss of the connection, like the grace of a stream. */
const VIEWER_RETURN_MS = 30_000;
/** A hold ends by itself when the orchestrator that keeps renewing it is gone. */
const HOLD_MS = 180_000;
const ADB_TIMEOUT_MS = 5_000;

type SizeDisplay = (area: ViewerArea | null) => Promise<unknown>;

interface SizedDisplay {
  size: SizeDisplay;
  /** The viewers that fit the display to their window. The last one to change decides. */
  viewers: Map<AbortSignal, ViewerArea>;
  /** What the display was last fitted to. Undefined while that is not known. */
  current?: ViewerArea | null;
  change: Promise<void>;
  timer?: NodeJS.Timeout;
}

/**
 * Fits displays to the windows of their viewers while they stream.
 *
 * The configured size of a device is never changed: a fitted size lasts as long
 * as a viewer asks for it, and a workflow run suspends it, because the
 * coordinates of its steps belong to the configured size.
 */
@Injectable()
export class DisplaySizeService implements OnModuleDestroy {
  private readonly logger = new Logger(DisplaySizeService.name);
  private readonly displays = new Map<string, SizedDisplay>();
  private readonly holds = new Map<string, Map<string, NodeJS.Timeout>>();

  constructor(
    private readonly adb: AdbService,
    private readonly scrcpy: ScrcpyService,
    private readonly sessions: DisplaySessionService,
    private readonly config: SidecarConfigService,
  ) {}

  onModuleDestroy() {
    for (const { timer } of this.displays.values()) clearTimeout(timer);
    for (const holds of this.holds.values())
      for (const timer of holds.values()) clearTimeout(timer);
  }

  /** Fits the session's display to a viewer's window, or stops doing so with null. */
  async fit(
    session: DisplaySession,
    area: ViewerArea | null,
    connection: AbortSignal,
  ) {
    const { newDisplay } = session;
    if (!newDisplay && this.config.externalAdbEnabled) {
      // The screen of someone's phone is never resized.
      if (!area) return;
      throw new ConflictException("The screen of a phone keeps its own size.");
    }
    if (connection.aborted) return;
    const key = newDisplay ? `session:${session.id}` : deviceKey(session.udid);
    const display = newDisplay
      ? this.display(
          key,
          (wanted) => this.sizeVirtualDisplay(session.id, newDisplay, wanted),
          // It was created at its configured size.
          null,
        )
      : this.display(key, (wanted) => this.sizeDevice(session.udid, wanted));
    const isNew = !display.viewers.has(connection);
    display.viewers.delete(connection);
    // Since the last viewer, the device may have been replaced or changed by hand.
    if (isNew && !newDisplay) display.current = undefined;
    if (area) {
      display.viewers.set(connection, area);
      if (isNew)
        connection.addEventListener(
          "abort",
          () => this.viewerLeft(key, display, connection),
          { once: true },
        );
    }
    await this.settle(key, display);
  }

  /** Keeps a device at its configured size until it is released or the hold runs out. */
  async hold(udid: string, holdId: string) {
    const key = deviceKey(udid);
    const holds = this.holds.get(key) ?? new Map<string, NodeJS.Timeout>();
    this.holds.set(key, holds);
    const isRenewal = holds.has(holdId);
    clearTimeout(holds.get(holdId));
    const timer = setTimeout(
      () => settleInBackground("Display size", this.releaseHold(udid, holdId)),
      HOLD_MS,
    );
    timer.unref();
    holds.set(holdId, timer);
    if (isRenewal) return;
    await this.settle(
      key,
      this.display(key, (area) => this.sizeDevice(udid, area)),
    );
  }

  async releaseHold(udid: string, holdId: string) {
    const key = deviceKey(udid);
    const holds = this.holds.get(key);
    if (!holds?.has(holdId)) return;
    clearTimeout(holds.get(holdId));
    holds.delete(holdId);
    if (holds.size) return;
    this.holds.delete(key);
    const display = this.displays.get(key);
    if (display) await this.settle(key, display);
  }

  private display(
    key: string,
    size: SizeDisplay,
    current?: null,
  ): SizedDisplay {
    let display = this.displays.get(key);
    if (!display) {
      display = {
        size,
        viewers: new Map(),
        current,
        change: Promise.resolve(),
      };
      this.displays.set(key, display);
    }
    return display;
  }

  private viewerLeft(
    key: string,
    display: SizedDisplay,
    connection: AbortSignal,
  ) {
    if (!display.viewers.delete(connection)) return;
    const settle = () =>
      settleInBackground("Display size", this.settle(key, display));
    if (display.viewers.size) {
      settle();
      return;
    }
    clearTimeout(display.timer);
    display.timer = setTimeout(settle, VIEWER_RETURN_MS);
    display.timer.unref();
  }

  /** Brings the display to the size it should have by the time earlier changes are done. */
  private async settle(key: string, display: SizedDisplay) {
    clearTimeout(display.timer);
    display.timer = undefined;
    const change = display.change.then(async () => {
      const wanted = this.holds.has(key)
        ? null
        : ([...display.viewers.values()].at(-1) ?? null);
      if (isSameArea(display.current, wanted)) return;
      display.current = undefined;
      await display.size(wanted);
      display.current = wanted;
    });
    display.change = change.catch(() => {
      // The caller that awaits this change reports it; the next one still runs.
    });
    try {
      await change;
    } finally {
      // Without viewers the next one starts from what the device says.
      if (
        !display.viewers.size &&
        !display.timer &&
        !this.holds.has(key) &&
        this.displays.get(key) === display
      )
        this.displays.delete(key);
    }
  }

  private async sizeVirtualDisplay(
    sessionId: string,
    configured: DisplayNewDisplayConfig,
    area: ViewerArea | null,
  ) {
    if (!this.sessions.find(sessionId)) return;
    await this.scrcpy.resizeDisplay(
      sessionId,
      area ? fitDisplay(area, configured, "fixed") : configured,
    );
  }

  private async sizeDevice(udid: string, area: ViewerArea | null) {
    if (!area) {
      await this.adb.shell(udid, [restoreDisplayScript], ADB_TIMEOUT_MS);
      return;
    }
    const { stdout } = await this.adb.shell(
      udid,
      [readDisplayScript],
      ADB_TIMEOUT_MS,
    );
    const configured = parseConfiguredDisplay(stdout);
    if (!configured)
      throw new ConflictException("The device did not report its size.");
    const fitted = fitDisplay(area, configured, "free");
    // Android takes the size of the device as it stands upright.
    const size = configured.turned
      ? { ...fitted, width: fitted.height, height: fitted.width }
      : fitted;
    await this.adb.shell(udid, [fitDisplayScript(size)], ADB_TIMEOUT_MS);
    this.logger.debug(
      `[display-size:${udid}] fitted to ${fitted.width}x${fitted.height} at ${fitted.dpi} dpi`,
    );
  }
}

const isSameArea = (
  current: ViewerArea | null | undefined,
  wanted: ViewerArea | null,
) =>
  current === wanted ||
  (Boolean(current && wanted) &&
    current?.width === wanted?.width &&
    current?.height === wanted?.height &&
    current?.pixelRatio === wanted?.pixelRatio);

const deviceKey = (udid: string) => `device:${udid}`;
