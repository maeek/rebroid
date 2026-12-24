import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { WorkspaceCatalog } from '@rebroid/core/contracts/container-workspaces';
import {
  STREAM_RELAY,
  type StreamRelayPort,
} from '../../stream-relay/contracts/stream-relay.port';
import { WorkspaceQuotaService } from '../lifecycle/workspace-quota.service';
import { WorkspaceRuntimeService } from '../runtime/workspace-runtime.service';
import { workspaceImages } from './workspace-images';

/** What a new workspace can be made of, and what this deployment allows. */
@Injectable()
export class WorkspaceCatalogService {
  private readonly idleMinutes: number;

  constructor(
    config: ConfigService,
    private readonly quota: WorkspaceQuotaService,
    private readonly runtime: WorkspaceRuntimeService,
    @Inject(STREAM_RELAY)
    private readonly relay: Pick<StreamRelayPort, 'installed'>,
  ) {
    this.idleMinutes = config.getOrThrow<number>(
      'app.containerWorkspaces.idleMinutes',
    );
  }

  read(): WorkspaceCatalog {
    return {
      images: workspaceImages.map(
        ({ id, name, digest, pinnedOn, selkiesVersion, defaults }) => ({
          id,
          name,
          digest,
          pinnedOn,
          selkiesVersion,
          defaults,
        }),
      ),
      limits: this.quota.limits,
      idleMinutes: this.idleMinutes || null,
      firewallMissing: this.runtime.firewallMissing,
      relayInstalled: this.relay.installed,
    };
  }
}
