import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
} from '@nestjs/common';
import type {
  DownloadGuestTools,
  GuestToolsDownload,
} from '@rebroid/core/virtual-machines/guest-tools';
import {
  LibvirtAdapterError,
  type StoragePoolRef,
} from '@rebroid/libvirt-adapter/contracts';
import { getErrorMessage } from '../../common/error-message';
import { JOB_LOG, type JobLogPort } from '../../job-log/contracts/job-log.port';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { StoragePoolLifecycleService } from '../lifecycle/storage-pool-lifecycle.service';
import { GuestToolsImageRepository } from '../persistence/guest-tools-image.repository';
import type { Caller } from '../scope/caller';
import {
  type DiscDownload,
  DiscDownloadError,
  openDiscDownload,
} from './disc-download';

const megabyte = 1024 ** 2;

/**
 * Downloads a disc of guest tools into a host's storage when an administrator
 * asks, never by itself, and approves it. The answer comes once the server has
 * said what it sends; the rest is a job of the job log.
 */
@Injectable()
export class GuestToolsDownloadService implements OnModuleDestroy {
  private readonly logger = new Logger(GuestToolsDownloadService.name);
  private readonly stopping = new AbortController();
  /** The volumes that are on their way, by `host/pool/name`. */
  private readonly active = new Set<string>();

  constructor(
    private readonly model: InventoryReadModel,
    private readonly pools: StoragePoolLifecycleService,
    private readonly images: GuestToolsImageRepository,
    @Inject(JOB_LOG) private readonly jobs: JobLogPort,
  ) {}

  onModuleDestroy() {
    this.stopping.abort(new Error('Rebroid stopped.'));
  }

  async start(
    caller: Caller,
    pool: StoragePoolRef,
    { url, sha256 }: DownloadGuestTools,
  ): Promise<GuestToolsDownload> {
    // Fails for a pool that is off or unknown before anything is downloaded.
    const { host, volumes } = await this.model.listVolumes(
      caller,
      pool.hostId,
      pool.uuid,
    );
    let report = (_megabytes: number): void => undefined;
    const download = await openDiscDownload(url, {
      sha256,
      signal: this.stopping.signal,
      onProgress: (megabytes) => report(megabytes),
    });
    const { name, sizeBytes } = download;
    const key = `${pool.hostId}/${pool.uuid}/${name}`;
    if (
      this.active.has(key) ||
      volumes.some((volume) => volume.name === name)
    ) {
      download.cancel();
      throw new LibvirtAdapterError('InvalidState', undefined, 'volume_exists');
    }
    this.active.add(key);
    const job = this.jobs.start({
      kind: 'guest_tools_download',
      subject: name,
      host: { id: pool.hostId, name: host.name },
      startedByUserId: caller.userId,
    });
    const total = Math.ceil(sizeBytes / megabyte);
    job.line(`Downloading ${total} MB from ${download.host}.`);
    report = (megabytes) => job.progress(megabytes, total);
    void this.store(caller, pool, url, download)
      .then(
        () => {
          job.line(`SHA-256: ${download.sha256()}`);
          job.succeed();
        },
        (error: unknown) => {
          this.logger.warn(
            `Downloading guest tools failed: ${getErrorMessage(error)}`,
          );
          job.fail(reasonOf(error));
        },
      )
      .finally(() => this.active.delete(key));
    return { volume: name, sizeBytes };
  }

  private async store(
    caller: Caller,
    pool: StoragePoolRef,
    sourceUrl: string,
    download: DiscDownload,
  ) {
    const { name, sizeBytes, body } = download;
    let failure: unknown;
    body.on('error', (error) => {
      failure = error;
    });
    try {
      await this.pools.uploadVolume(
        caller,
        pool,
        { name, sizeBytes },
        body,
        this.stopping.signal,
      );
    } catch (error) {
      download.cancel();
      // The adapter says that its transfer failed; the download knows why.
      throw failure ?? error;
    }
    await this.images.approve(pool, {
      volume: name,
      sourceUrl,
      sha256: download.sha256(),
      approvedByUserId: caller.userId,
    });
  }
}

const reasonOf = (error: unknown): string => {
  if (
    error instanceof DiscDownloadError ||
    error instanceof LibvirtAdapterError
  )
    return error.message;
  return 'The image could not be downloaded. The connection to the server broke off.';
};
