export interface ScreenSize {
  width: number;
  height: number;
}

const settingsPrefix = 'SETTINGS,';
const defaultDisplay = 'primary';
/** Far more than the settings of a page take. */
const maxSettingsBytes = 64 * 1024;

const startsWith = (message: Buffer, text: string) =>
  message.subarray(0, text.length).toString('latin1') === text;

const sideOf = (value: unknown) => {
  const side = Number(value);
  return Number.isInteger(side) && side > 0 ? side : null;
};

const parseSettings = (message: Buffer) => {
  if (message.length > maxSettingsBytes) return null;
  try {
    const parsed: unknown = JSON.parse(
      message.toString('utf8', settingsPrefix.length),
    );
    return typeof parsed === 'object' && parsed && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

/**
 * What the page of one stream asks Selkies about the size of the screen: `r,`
 * for its size, `s,` for its density, and both in its `SETTINGS`, which name
 * the size of the page's window only the first time. During a hold none of it
 * gets through, and the last of each is kept for later.
 */
export class WorkspaceSizeRequests {
  private hasSettings = false;
  private size: string | null = null;
  private density: string | null = null;

  /** What to send in place of the message, while the screen has to keep `held`. */
  pass(message: Buffer, held: ScreenSize | null): Buffer | string | null {
    if (startsWith(message, settingsPrefix)) {
      const isFirst = !this.hasSettings;
      this.hasSettings = true;
      return held ? this.settle(message, held, isFirst) : message;
    }
    if (!held) return message;
    if (startsWith(message, 'r,')) {
      this.size = message.toString();
      return null;
    }
    if (startsWith(message, 's,')) {
      this.density = message.toString();
      return null;
    }
    return message;
  }

  /** What was kept, to be sent once the hold is over. */
  takeWithheld(): string[] {
    const withheld = [this.density, this.size].filter(
      (message) => message !== null,
    );
    this.size = null;
    this.density = null;
    return withheld;
  }

  /** The settings with the held size in place of the page's own. Null for settings that cannot be read. */
  private settle(message: Buffer, held: ScreenSize, isFirst: boolean) {
    const settings = parseSettings(message);
    if (!settings) return null;
    const {
      manual_resolution: isManual,
      manual_width: manualWidth,
      manual_height: manualHeight,
      scaling_dpi: density,
      force_aligned_resolution: _aligned,
      ...others
    } = settings;
    const { displayId, initialClientWidth, initialClientHeight } = settings;
    if (isManual === true || isManual === 'true')
      this.keepSize(manualWidth, manualHeight, displayId);
    else if (isFirst)
      this.keepSize(initialClientWidth, initialClientHeight, displayId);
    if (sideOf(density)) this.density = `s,${sideOf(density)}`;
    return `${settingsPrefix}${JSON.stringify({
      ...others,
      manual_resolution: false,
      initialClientWidth: held.width,
      initialClientHeight: held.height,
    })}`;
  }

  private keepSize(width: unknown, height: unknown, displayId: unknown) {
    const [w, h] = [sideOf(width), sideOf(height)];
    const display =
      typeof displayId === 'string' && displayId ? displayId : defaultDisplay;
    if (w && h) this.size = `r,${w}x${h},${display}`;
  }
}
