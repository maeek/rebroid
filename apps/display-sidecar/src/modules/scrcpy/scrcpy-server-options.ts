import type { ScrcpyStreamOptions, ScrcpyTunnelMode } from "./scrcpy.types";

type ScrcpyServerSettings = {
  version: string;
  logLevel: string;
  controlEnabled: boolean;
  videoEncoder?: string;
  passive?: boolean;
};

type ScrcpyServerStreamOptions = Pick<
  ScrcpyStreamOptions,
  | "audio"
  | "audioCodec"
  | "bitrate"
  | "codec"
  | "constrainedBaseline"
  | "displayId"
  | "iFrameInterval"
  | "maxFps"
  | "maxSize"
  | "newDisplay"
>;

export function buildScrcpyServerOptions(
  options: ScrcpyServerStreamOptions,
  scid: string,
  tunnelMode: ScrcpyTunnelMode,
  {
    version,
    logLevel,
    controlEnabled,
    videoEncoder,
    passive,
  }: ScrcpyServerSettings,
): string[] {
  const serverOptions = [
    version,
    `scid=${scid}`,
    `log_level=${logLevel}`,
    "video=true",
    `audio=${options.audio ? "true" : "false"}`,
    `audio_codec=${options.audioCodec ?? "opus"}`,
    `control=${controlEnabled ? "true" : "false"}`,
    // GET_CLIPBOARD only returns the current text when autosync is disabled.
    "clipboard_autosync=false",
    "cleanup=true",
    `keep_active=${!passive}`,
    `power_on=${!passive}`,
    "send_device_meta=false",
    "send_frame_meta=true",
    `send_dummy_byte=${tunnelMode === "reverse" ? "false" : "true"}`,
    "send_stream_meta=true",
    `max_size=${options.maxSize}`,
    `video_bit_rate=${options.bitrate}`,
    `max_fps=${options.maxFps}`,
    `video_codec=${options.codec}`,
  ];
  if (videoEncoder) {
    serverOptions.push(`video_encoder=${videoEncoder}`);
  }

  if (options.newDisplay) {
    serverOptions.push(
      `new_display=${options.newDisplay.width}x${options.newDisplay.height}/${options.newDisplay.dpi}`,
      "vd_destroy_content=false",
      // Lets a viewer resize the display while it streams.
      "flex_display=true",
    );
    // The launcher of some Android 17 phones starts no apps without it.
    if (options.newDisplay.desktopMode) {
      serverOptions.push("vd_desktop_mode=true");
    }
  } else if (options.displayId !== undefined) {
    serverOptions.push(`display_id=${options.displayId}`);
  }

  if (tunnelMode !== "reverse") {
    serverOptions.push("tunnel_forward=true");
  }

  const codecOptions: string[] = [];
  if (options.iFrameInterval && options.iFrameInterval > 0) {
    codecOptions.push(
      `i-frame-interval:int=${options.iFrameInterval}`,
      "max-bframes:int=0",
    );
  }
  if (options.constrainedBaseline) {
    // MediaCodecInfo.CodecProfileLevel.AVCProfileConstrainedBaseline
    codecOptions.push("profile:int=65536");
  }
  if (codecOptions.length) {
    serverOptions.push(`video_codec_options=${codecOptions.join(",")}`);
  }

  return serverOptions;
}
