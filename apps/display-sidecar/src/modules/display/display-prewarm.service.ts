import { Injectable, Logger } from "@nestjs/common";
import { z } from "zod";
import { ScrcpyService } from "../scrcpy/scrcpy.service";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import { SidecarFeatureService } from "../shared/sidecar-feature.service";
import { DisplaySessionService } from "./display-session.service";
import {
  displaySourceOptions,
  resolveDisplayStreamProfile,
} from "./display-stream-profile";

/** The range is the stream profile's to enforce; this only checks the shape. */
const displayPrewarmSchema = z.object({
  bitrate: z.number().int().positive().optional(),
  audio: z.boolean().optional(),
});

/**
 * Starts a new session's capture with the stream its viewer is about to
 * request, so the viewer's first offer finds a key frame ready.
 */
@Injectable()
export class DisplayPrewarmService {
  private readonly logger = new Logger(DisplayPrewarmService.name);

  constructor(
    private readonly sessions: DisplaySessionService,
    private readonly scrcpy: ScrcpyService,
    private readonly config: SidecarConfigService,
    private readonly features: SidecarFeatureService,
  ) {}

  /**
   * Best effort: a failed pre-warm leaves the viewer to start capture itself
   * and never fails session creation. External devices stay passive until a
   * viewer connects.
   */
  start(sessionId: string, request: unknown): void {
    if (request === undefined || this.features.isExternalAdbEnabled()) return;
    const parsed = displayPrewarmSchema.safeParse(request);
    if (!parsed.success) return;
    try {
      const session = this.sessions.get(sessionId);
      if (!session.capabilities.includes("video")) return;
      this.scrcpy.prewarmStream({
        sessionId,
        ...displaySourceOptions(session, {
          profile: resolveDisplayStreamProfile({
            bitrate: parsed.data.bitrate,
          }),
          audio: parsed.data.audio ?? false,
          externalAdb: this.config.externalAdbEnabled,
        }),
        onActivity: () => this.sessions.touch(sessionId),
      });
    } catch (error) {
      this.logger.debug(
        `Display pre-warm skipped for ${sessionId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
