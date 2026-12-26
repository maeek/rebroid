import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  WorkspaceCatalog,
  WorkspaceCatalogImage,
} from '@rebroid/core/contracts/container-workspaces';
import {
  STREAM_RELAY,
  type StreamRelayPort,
} from '../../stream-relay/contracts/stream-relay.port';
import { WorkspaceQuotaService } from '../lifecycle/workspace-quota.service';
import { WorkspaceRuntimeService } from '../runtime/workspace-runtime.service';
import { OfferedImages } from './offered-images.service';

/** What a template can be made of, and what this deployment allows. */
@Injectable()
export class WorkspaceCatalogService {
  private readonly idleMinutes: number;

  constructor(
    config: ConfigService,
    private readonly images: OfferedImages,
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
      images: this.images.list().map((image) => ({
        id: image.id,
        name: image.name,
        category: image.category as WorkspaceCatalogImage['category'],
        description: image.description,
        registry: image.registry,
        digest: image.digest,
        pinnedOn: image.pinnedOn,
        downloadMb: image.downloadMb,
        defaults: image.defaults,
        takesArguments: image.start.argumentsVariable !== undefined,
      })),
      limits: this.quota.limits,
      idleMinutes: this.idleMinutes || null,
      firewallMissing: this.runtime.firewallMissing(),
      relayInstalled: this.relay.installed,
    };
  }
}
