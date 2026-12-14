import type {
  ScrcpyAttemptResult,
  ScrcpyAudioCodec,
  ScrcpyStreamOptions,
} from "./scrcpy.types";

export const audioConfigurationFailureReason =
  "invalid audio stream: scrcpy stream configuration failed on the device";
const firstStreamRestartDelayMs = 100;
const streamRestartBackoffMs = 500;
const stableStreamDurationMs = 30_000;

export const compatibilityProbeServices = [
  "input",
  "settings",
  "display",
  "SurfaceFlinger",
] as const;

export const displayDiagnosticPattern =
  /scrcpy|MediaCodec|ACodec|CCodec|OMX|SoftAVC|AudioRecord|AudioFlinger|AudioPolicy|opus|VirtualDisplay|BufferQueue|Surface|surfaceflinger|gralloc|ashmem|RenderEngine|hwservicemanager|adbd|InputManagerGlobal|KeyCharacterMap|IDisplayWindowListener|Can't find service/i;

export interface ScrcpyCompatibilityProbe {
  androidRelease: string;
  androidSdk: number | null;
  productBrand: string;
  productModel: string;
  buildId: string;
  redroidVersion: string;
  services: Record<
    (typeof compatibilityProbeServices)[number],
    "found" | "missing" | "unknown"
  >;
  encoders: string[];
  diagnostics: string[];
}

const isCompatibilityService = (
  value: string,
): value is (typeof compatibilityProbeServices)[number] =>
  compatibilityProbeServices.some((service) => service === value);

export const parseCompatibilityProbe = (
  output: string,
  logcat: string,
): ScrcpyCompatibilityProbe => {
  const props = new Map<string, string>();
  const services = Object.fromEntries(
    compatibilityProbeServices.map((service) => [service, "unknown"]),
  ) as ScrcpyCompatibilityProbe["services"];
  const encoders: string[] = [];
  let section = "";

  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (
      line === "== props ==" ||
      line === "== services ==" ||
      line === "== encoders =="
    ) {
      section = line;
      continue;
    }
    const separator = line.indexOf("=");
    if (section === "== props ==" && separator > 0) {
      props.set(line.slice(0, separator), line.slice(separator + 1));
      continue;
    }
    if (section === "== services ==" && separator > 0) {
      const name = line.slice(0, separator);
      if (isCompatibilityService(name)) {
        services[name] =
          line.slice(separator + 1) === "found" ? "found" : "missing";
      }
      continue;
    }
    if (section === "== encoders ==" && encoders.length < 80) {
      encoders.push(line);
    }
  }

  const sdk = Number(props.get("ro.build.version.sdk"));
  return {
    androidRelease: props.get("ro.build.version.release") ?? "",
    androidSdk: Number.isFinite(sdk) ? sdk : null,
    productBrand: props.get("ro.product.brand") ?? "",
    productModel: props.get("ro.product.model") ?? "",
    buildId: props.get("ro.build.id") ?? "",
    redroidVersion: props.get("ro.redroid.version") ?? "",
    services,
    encoders,
    diagnostics: logcat
      .split(/\r?\n/)
      .filter((line) => displayDiagnosticPattern.test(line))
      .slice(-40),
  };
};

const isRedroidProbe = (probe: ScrcpyCompatibilityProbe) =>
  Boolean(probe.redroidVersion) ||
  /redroid/i.test(`${probe.productBrand} ${probe.productModel}`);

/**
 * ReDroid ships no Opus encoder, and its encoders run on the host CPU anyway,
 * so it sends raw PCM for the sidecar to encode once per source. Other devices
 * encode Opus themselves at no host cost and fall back to raw if that fails.
 */
export function initialScrcpyAudioCodec(
  probe: ScrcpyCompatibilityProbe | null,
  rawAudioAvailable: boolean,
): ScrcpyAudioCodec {
  return rawAudioAvailable && probe && isRedroidProbe(probe) ? "raw" : "opus";
}

const canFallBackToRawAudio = (
  options: ScrcpyStreamOptions,
  rawAudioAvailable: boolean,
) => options.audio && rawAudioAvailable && options.audioCodec !== "raw";

export const shouldRetryWithoutStreamControl = (
  errorMessage: string,
  probe: ScrcpyCompatibilityProbe | null,
) => {
  const diagnostics = probe?.diagnostics.join("\n") ?? "";
  const text = `${errorMessage}\n${diagnostics}`;
  const androidSdk = probe?.androidSdk ?? 0;
  const mayBeAndroid15OrNewer = !probe || androidSdk >= 35;
  const redroidLike =
    /redroid/i.test(
      `${probe?.productBrand ?? ""} ${probe?.productModel ?? ""} ${probe?.redroidVersion ?? ""}`,
    ) || !probe;

  return (
    redroidLike &&
    mayBeAndroid15OrNewer &&
    /InputManagerGlobal|getInputDevice|KeyCharacterMap|Can't find service: settings|Can't find service: input|control|Timed out connecting to scrcpy socket/i.test(
      text,
    )
  );
};

type ScrcpyInitialRetry = {
  options: ScrcpyStreamOptions;
  disablesAudio: boolean;
  description: string;
  reconnectMessage: string;
};

export function planScrcpyInitialRetry(
  options: ScrcpyStreamOptions,
  errorMessage: string,
  probe: ScrcpyCompatibilityProbe | null,
  rawAudioAvailable = false,
): ScrcpyInitialRetry | null {
  if (
    options.constrainedBaseline &&
    (errorMessage === "scrcpy stream configuration failed on the device" ||
      errorMessage === "scrcpy video socket closed during startup.")
  ) {
    return {
      options: { ...options, constrainedBaseline: false },
      disablesAudio: false,
      description: "the device encoder's default H.264 profile",
      reconnectMessage:
        "Retrying with the device encoder's default H.264 profile.",
    };
  }
  if (
    errorMessage === audioConfigurationFailureReason &&
    canFallBackToRawAudio(options, rawAudioAvailable)
  ) {
    return {
      options: { ...options, audioCodec: "raw" },
      disablesAudio: false,
      description: "raw audio encoded by the sidecar",
      reconnectMessage: "Retrying live display with sidecar audio encoding...",
    };
  }
  if (options.audio && errorMessage === audioConfigurationFailureReason) {
    return {
      options: {
        ...options,
        audio: false,
        compatibilityMode: "audio-disabled",
      },
      disablesAudio: true,
      description: "video only",
      reconnectMessage:
        "Retrying live display without Android audio capture...",
    };
  }
  if (
    options.control !== false &&
    !options.newDisplay &&
    (options.displayId === undefined || options.displayId === 0) &&
    shouldRetryWithoutStreamControl(errorMessage, probe)
  ) {
    return {
      options: {
        ...options,
        control: false,
        compatibilityMode: "stream-control-disabled",
      },
      disablesAudio: false,
      description: "ADB control fallback",
      reconnectMessage:
        "Retrying live display without scrcpy stream control...",
    };
  }
  return null;
}

export function planScrcpyRestart(
  options: ScrcpyStreamOptions,
  result: ScrcpyAttemptResult,
  audioAlreadyDisabled: boolean,
  rawAudioRequested = false,
) {
  // The session asks for raw audio when the device rejected Opus and the
  // sidecar encoder is installed; a rejected raw stream disables audio.
  const switchesToRawAudio =
    options.audio &&
    rawAudioRequested &&
    !audioAlreadyDisabled &&
    options.audioCodec !== "raw";
  const disablesAudio =
    options.audio &&
    !switchesToRawAudio &&
    (result.reason === audioConfigurationFailureReason || audioAlreadyDisabled);
  let nextOptions = options;
  if (disablesAudio) {
    nextOptions = {
      ...options,
      audio: false,
      compatibilityMode: "audio-disabled",
    };
  } else if (switchesToRawAudio) {
    nextOptions = { ...options, audioCodec: "raw" };
  }
  if (
    options.constrainedBaseline &&
    result.bytesForwarded === 0 &&
    (result.reason ===
      "invalid video stream: scrcpy stream configuration failed on the device" ||
      result.reason === "display stream socket closed")
  ) {
    return {
      options: { ...nextOptions, constrainedBaseline: false },
      disablesAudio,
      switchesToRawAudio,
    };
  }
  return { options: nextOptions, disablesAudio, switchesToRawAudio };
}

export function planScrcpyRestartBackoff(
  previousAttempt: number,
  durationMs = 0,
) {
  const attempt = durationMs > stableStreamDurationMs ? 0 : previousAttempt + 1;
  // The first restart of a stream that worked is nearly immediate; repeated
  // failures back off.
  const delayMs =
    attempt <= 1
      ? firstStreamRestartDelayMs
      : Math.min(streamRestartBackoffMs * 2 ** Math.min(attempt - 2, 4), 5_000);
  return { attempt, delayMs };
}

export function compatibilityModeMessage(
  mode: ScrcpyStreamOptions["compatibilityMode"],
) {
  if (mode === "audio-disabled") {
    return "Audio capture is disabled for this stream after Android rejected the audio setup.";
  }
  if (mode === "stream-control-disabled") {
    return "Stream control is disabled for this Android build; viewer controls use ADB fallback.";
  }
  return "Using the standard scrcpy display stream.";
}

export function compatibilityProbeSummary(
  probe: ScrcpyCompatibilityProbe | null,
) {
  if (!probe) {
    return "Android compatibility diagnostics were unavailable.";
  }
  const version = [
    probe.androidRelease,
    probe.androidSdk && `API ${probe.androidSdk}`,
  ]
    .filter(Boolean)
    .join(" ");
  const services = Object.entries(probe.services)
    .map(([name, status]) => `${name}:${status}`)
    .join(" ");
  return [
    version || "Android version unknown",
    [probe.productBrand, probe.productModel].filter(Boolean).join(" ") ||
      "unknown device",
    probe.buildId ? `build ${probe.buildId}` : null,
    services,
  ]
    .filter(Boolean)
    .join("; ");
}

export function latestCompatibilityDiagnostic(
  probe: ScrcpyCompatibilityProbe | null,
) {
  return probe?.diagnostics.at(-1)?.slice(0, 260);
}
