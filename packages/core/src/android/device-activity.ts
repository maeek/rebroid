import { quoteDeviceArgument, type RunOnDevice } from "./device-command";

export const deviceLinkMaxLength = 4_000;
export const activityExtrasMax = 20;
export const activityExtraMaxLength = 2_000;

/** The name of a class, or a dot and the part of it after the name of the package. */
export const activityNamePattern =
  /^\.?[A-Za-z_][A-Za-z0-9_$]*(?:\.[A-Za-z_][A-Za-z0-9_$]*)*$/;
export const activityExtraNamePattern = /^[A-Za-z_][A-Za-z0-9_.:-]{0,199}$/;

/** Links that open files or data of the device, run code, or hold an intent of their own. */
const refusedSchemes = new Set([
  "android-app",
  "content",
  "data",
  "file",
  "intent",
  "javascript",
]);

export const deviceLinkIssue = (link: string): string | undefined => {
  // Nothing may hide the scheme: some apps leave out spaces and control characters.
  const [, scheme] =
    /^([A-Za-z][A-Za-z0-9+.-]*):[^\s\p{Cc}]+$/u.exec(link) ?? [];
  if (!scheme)
    return "The link must be a URL with its scheme, such as https://example.com or myapp://page, without spaces.";
  return refusedSchemes.has(scheme.toLowerCase())
    ? `Links with ${scheme.toLowerCase()}: are not allowed.`
    : undefined;
};

export type DeviceActivityRequest =
  | {
      kind: "link";
      url: string;
      /** The app that opens it. Empty to let Android choose. */
      packageName: string;
    }
  | {
      kind: "activity";
      packageName: string;
      activity: string;
      extras: Readonly<Record<string, string>>;
    };

export interface DeviceActivityStart {
  started: boolean;
  /** Why Android did not start it. */
  reason: string | null;
}

const startArguments = (request: DeviceActivityRequest) => {
  if (request.kind === "link")
    return [
      "-a android.intent.action.VIEW",
      `-d ${quoteDeviceArgument(request.url)}`,
      ...(request.packageName
        ? [`-p ${quoteDeviceArgument(request.packageName)}`]
        : []),
    ];
  const { packageName, activity, extras } = request;
  // As in a manifest, a name without a dot is one of the package.
  const name = activity.includes(".") ? activity : `.${activity}`;
  return [
    `-n ${quoteDeviceArgument(`${packageName}/${name}`)}`,
    ...Object.entries(extras).map(
      ([key, value]) =>
        `--es ${quoteDeviceArgument(key)} ${quoteDeviceArgument(value)}`,
    ),
  ];
};

/** Opens a link or starts an activity through the shell of a device. */
export const startDeviceActivity = async (
  run: RunOnDevice,
  request: DeviceActivityRequest,
): Promise<DeviceActivityStart> => {
  const { stdout, stderr, exitCode } = await run(
    `am start ${startArguments(request).join(" ")}`,
  );
  // Older versions of Android end with 0 after an error too.
  const error = `${stderr}\n${stdout}`
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => /^(?:Error:|Security exception|java\.lang\.)/.test(line));
  if (exitCode === 0 && !error) return { started: true, reason: null };
  return {
    started: false,
    // Android repeats the whole request, with its extras, after these words.
    reason: error?.split(/ Intent \{/, 1)[0].slice(0, 300) || null,
  };
};
