import type { ScrcpyStreamOptions } from "./scrcpy.types";

export class ScrcpyStreamSessionRegistry {
  private readonly audioDisabledSessions = new Set<string>();
  private readonly rawAudioSessions = new Set<string>();

  beginStream(options: ScrcpyStreamOptions): ScrcpyStreamOptions {
    if (!options.audio) {
      this.audioDisabledSessions.delete(options.sessionId);
      this.rawAudioSessions.delete(options.sessionId);
    }

    const audioDisabled =
      options.audio && this.audioDisabledSessions.has(options.sessionId);
    const effectiveOptions: ScrcpyStreamOptions = {
      ...options,
      audio: options.audio && !audioDisabled,
      audioCodec: this.rawAudioSessions.has(options.sessionId)
        ? "raw"
        : options.audioCodec,
      control: options.control ?? true,
      compatibilityMode:
        options.compatibilityMode ??
        (audioDisabled ? "audio-disabled" : "normal"),
    };

    return effectiveOptions;
  }

  closeSession(sessionId: string): void {
    this.audioDisabledSessions.delete(sessionId);
    this.rawAudioSessions.delete(sessionId);
  }

  /** The device rejected Opus; later attempts capture raw audio instead. */
  useRawAudio(sessionId: string): void {
    this.rawAudioSessions.add(sessionId);
  }

  usesRawAudio(sessionId: string): boolean {
    return this.rawAudioSessions.has(sessionId);
  }

  markAudioDisabled(sessionId: string): void {
    this.audioDisabledSessions.add(sessionId);
  }

  isAudioDisabled(sessionId: string): boolean {
    return this.audioDisabledSessions.has(sessionId);
  }
}
