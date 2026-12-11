import type {
  ExternalDesktopMode,
  ExternalDeviceProfile,
  ExternalExtraDisplay,
} from "@rebroid/android-application-core/android-device";

const probeStart = "REBROID_DESKTOP_PROBE";
const probeEnd = "REBROID_DESKTOP_PROBE_END";
// From One UI 8, which ships with Android 16, DeX starts on its own on a
// virtual display. Samsung renames DeX components between releases and does
// not document its One UI version property, so neither decides availability:
// they are only reported.
const minimumDexSdk = 36;
// scrcpy creates virtual displays from Android 10.
const minimumVirtualDisplaySdk = 29;
const dexPackagePattern =
  "desktopmode|dexsystemui|desktopsystemui|desktoplauncher";
const reportedPackageLimit = 8;

const probeProperties = {
  manufacturer: "ro.product.manufacturer",
  model: "ro.product.model",
  androidRelease: "ro.build.version.release",
  sdk: "ro.build.version.sdk",
  oneUi: "ro.build.version.oneui",
} as const;
type ProbeProperty = keyof typeof probeProperties;

/**
 * Prints the properties that decide whether Samsung DeX can run on a headless
 * virtual display. Earlier One UI releases only start DeX on a physical or
 * wireless external display. The output is delimited so it can share one
 * shell request with other verification probes.
 */
export const desktopModeProbeCommand = [
  `echo ${probeStart}`,
  ...Object.entries(probeProperties).map(
    ([name, property]) => `echo "${name}=$(getprop ${property})"`,
  ),
  `echo "dex=$(pm list packages 2>/dev/null | grep -i -E '${dexPackagePattern}' | head -n ${reportedPackageLimit} | tr '\\n' ' ')"`,
  `echo ${probeEnd}`,
].join("; ");

export type DesktopModeReport = Record<ProbeProperty, string> & {
  /** DeX components the device lists, for diagnostics only. */
  dexPackages: string[];
  /** Whether scrcpy can create a second display on this device. */
  virtualDisplays: boolean;
  desktopMode: ExternalDesktopMode | null;
  /** Why the device does not offer a desktop, or null when it does. */
  reason: string | null;
};

// Property values come from the device: keep them short and printable.
const printable = (text: string) =>
  text.replace(/[^\w .()+-]/g, "").slice(0, 64);

function readDesktopProbe(output: string) {
  const lines = output.split(/\r?\n/).map((line) => line.trim());
  const start = lines.indexOf(probeStart);
  const end = lines.indexOf(probeEnd);
  if (start < 0 || end <= start) return undefined;
  const values = new Map<string, string>();
  for (const line of lines.slice(start + 1, end)) {
    const separator = line.indexOf("=");
    if (separator > 0)
      values.set(line.slice(0, separator), line.slice(separator + 1));
  }
  const dex = values.get("dex");
  if (dex === undefined || !values.has("sdk")) return undefined;
  const properties = Object.fromEntries(
    Object.keys(probeProperties).map((name) => [
      name,
      printable(values.get(name) ?? ""),
    ]),
  ) as Record<ProbeProperty, string>;
  const dexPackages = dex
    .split(/\s+/)
    .filter((entry) => entry.startsWith("package:"))
    .map((entry) => entry.slice("package:".length).replace(/[^\w.]/g, ""))
    .filter(Boolean)
    .slice(0, reportedPackageLimit);
  return { ...properties, dexPackages };
}

function unavailableReason(
  probe: NonNullable<ReturnType<typeof readDesktopProbe>>,
) {
  if (probe.manufacturer.toLowerCase() !== "samsung")
    return "Samsung DeX needs a Samsung device.";
  if (!/^\d+$/.test(probe.sdk) || Number(probe.sdk) < minimumDexSdk)
    return "DeX without a monitor needs Android 16 (One UI 8) or later.";
  return null;
}

/** Explains whether a device offers a headless desktop, from probe output. */
export function reportDesktopMode(
  output: string,
): DesktopModeReport | undefined {
  const probe = readDesktopProbe(output);
  if (!probe) return undefined;
  const reason = unavailableReason(probe);
  return {
    ...probe,
    virtualDisplays:
      /^\d+$/.test(probe.sdk) && Number(probe.sdk) >= minimumVirtualDisplaySdk,
    desktopMode: reason ? null : "samsung-dex",
    reason,
  };
}

/** What a verified connection records about the displays it can open. */
export function parseDisplayCapabilities(output: string): {
  desktopMode?: ExternalDesktopMode;
  virtualDisplays?: true;
} {
  const report = reportDesktopMode(output);
  return {
    ...(report?.desktopMode && { desktopMode: report.desktopMode }),
    ...(report?.virtualDisplays && { virtualDisplays: true as const }),
  };
}

/** The device facts a verified connection keeps for the console. */
export function parseDeviceProfile(
  output: string,
): ExternalDeviceProfile | undefined {
  const report = reportDesktopMode(output);
  if (!report || (!report.manufacturer && !report.model)) return undefined;
  let extraDisplay: ExternalExtraDisplay | undefined;
  if (report.desktopMode) extraDisplay = report.desktopMode;
  else if (report.virtualDisplays) extraDisplay = "second";
  return {
    manufacturer: report.manufacturer,
    model: report.model,
    androidRelease: report.androidRelease,
    sdk: report.sdk,
    ...(report.oneUi && { oneUi: report.oneUi }),
    ...(extraDisplay && { extraDisplay }),
  };
}

export function parseDesktopMode(
  output: string,
): ExternalDesktopMode | undefined {
  return reportDesktopMode(output)?.desktopMode ?? undefined;
}

/** One log line that explains why a device did or did not offer a desktop. */
export function describeDesktopMode(output: string) {
  const report = reportDesktopMode(output);
  if (!report) return "desktop mode probe returned no result";
  const facts = `manufacturer=${report.manufacturer || "unknown"} model=${report.model || "unknown"} sdk=${report.sdk || "unknown"} oneui=${report.oneUi || "none"} dex=${report.dexPackages.join(",") || "none"} second-display=${report.virtualDisplays ? "yes" : "no"}`;
  return report.desktopMode
    ? `desktop mode ${report.desktopMode} available (${facts})`
    : `desktop mode unavailable: ${report.reason} (${facts})`;
}
