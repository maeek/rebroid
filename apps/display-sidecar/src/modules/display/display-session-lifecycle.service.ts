import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from "@nestjs/common";
import { ExternalAdbAttachments } from "../external-adb/external-adb-attachments";
import { ScrcpyService } from "../scrcpy/scrcpy.service";
import { settleInBackground } from "../shared/fault-isolation";
import { DisplaySessionService } from "./display-session.service";
import { DisplayWebrtcService } from "./display-webrtc.service";

@Injectable()
export class DisplaySessionLifecycleService
  implements OnModuleInit, OnModuleDestroy
{
  private unsubscribe: (() => void) | null = null;
  private unsubscribeVerification?: () => void;
  private unsubscribeAttachment?: () => void;

  constructor(
    private readonly sessions: DisplaySessionService,
    private readonly scrcpy: ScrcpyService,
    private readonly webrtc: DisplayWebrtcService,
    @Optional() private readonly attachments?: ExternalAdbAttachments,
  ) {}

  onModuleInit(): void {
    this.unsubscribe = this.sessions.onClosed((sessionId) => {
      this.webrtc.stopSession(sessionId);
      this.scrcpy.closeSession(sessionId);
    });
    const attachments = this.attachments;
    this.unsubscribeVerification = attachments?.onVerified((id) => {
      settleInBackground(
        "External scrcpy upload recovery",
        this.scrcpy.recoverExternalUploads(id, (owner) =>
          attachments.hasAttachment(owner),
        ),
      );
    });
    this.unsubscribeAttachment = this.attachments?.onRetired((attachmentId) =>
      this.sessions.releaseForAttachment(attachmentId),
    );
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.unsubscribeVerification?.();
    this.unsubscribeAttachment?.();
  }
}
