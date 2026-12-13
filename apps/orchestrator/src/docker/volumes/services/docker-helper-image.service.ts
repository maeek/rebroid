import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DockerEngineService } from '../../engine/services/docker-engine.service';

/**
 * The image volume helpers run: `BACKUP_HELPER_IMAGE` when set, otherwise the
 * orchestrator's own image, which ships `du`, `df`, GNU tar and zstd.
 */
@Injectable()
export class DockerHelperImageService {
  private readonly logger = new Logger(DockerHelperImageService.name);
  private selfImage?: Promise<string | null>;

  constructor(
    private readonly engine: DockerEngineService,
    private readonly config: ConfigService,
  ) {}

  /** The helper image, or null when the orchestrator is not in a container and none is configured. */
  resolve(): Promise<string | null> {
    const configured = this.config
      .get<string>('app.backups.helperImage')
      ?.trim();
    if (configured) return Promise.resolve(configured);
    this.selfImage ??= this.engine
      .read(
        () =>
          this.engine.docker
            .getContainer(this.engine.orchestratorHostname)
            .inspect(),
        'Inspect orchestrator container',
      )
      .then(({ Image }) => (typeof Image === 'string' && Image ? Image : null))
      .catch((error: unknown) => {
        if (this.engine.isDockerNotFound(error)) {
          this.logger.log(
            'The orchestrator is not running in a container and BACKUP_HELPER_IMAGE is unset; volume helpers are unavailable.',
          );
          return null;
        }
        // Retry the lookup on the next call.
        this.selfImage = undefined;
        throw error;
      });
    return this.selfImage;
  }
}
