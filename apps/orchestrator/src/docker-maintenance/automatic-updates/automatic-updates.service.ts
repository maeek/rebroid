import {
  HttpException,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { ContainerUpdate } from '@rebroid/core/contracts/docker';
import {
  isEngineUnavailable,
  mayHaveRun,
  type PlatformContainer,
} from '@rebroid/engine-adapter/contracts';
import { getErrorMessage } from '../../common/error-message';
import { publicFailureMessage } from '../../common/errors/public-failure-message';
import { asRecord } from '../../common/object-record';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import { DOCKER_FEATURE } from '../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  DockerContainerUpdateService,
  type NewestImage,
} from '../containers/services/docker-container-update.service';
import { isUnsupported } from '../registry/image-registry.service';
import { ContainerActivityService } from '../workflows/container-activity.service';
import {
  AutomaticUpdateSettingsService,
  ownNameOf,
} from './automatic-update-settings.service';
import {
  AutomaticUpdatesRepository,
  type ContainerKey,
} from './automatic-updates.repository';
import type { ContainerAutomaticUpdate } from './container-automatic-update.entity';
import { followUpdate } from './follow-update';

const dayMs = 24 * 60 * 60_000;
/** The task does not start at the same second every night. */
const toleranceMs = 60 * 60_000;

/** The names that a container has during an update, and keeps when the update was cut short. */
const leftoverName = /-(?:before|update)-[0-9a-f]{8}$/;

const outdatedAgent =
  'The agent of this host is too old for this. Update it first.';

interface FollowedContainer {
  row: ContainerAutomaticUpdate;
  container: PlatformContainer;
}

type AttemptResult = 'updated' | 'rolled-back' | 'failed' | 'uncertain';

/** What went wrong for good, which a registry that does not answer does not hide. */
const isUnresolved = ({ result }: ContainerAutomaticUpdate) =>
  result === 'rolled-back' || result === 'failed' || result === 'updating';

const isLost = (error: unknown) =>
  error instanceof Error && mayHaveRun(error.cause);

/** The host went away, or a restore began. Nothing more is started there. */
const endsHost = (error: unknown) =>
  isEngineUnavailable(error) ||
  (error instanceof HttpException &&
    asRecord(error.getResponse())?.code === 'restore_in_progress');

/**
 * Updates the containers that an administrator chose, one at a time on each
 * host. An image that did not work is not tried again, and neither is one
 * whose update has an unknown end.
 */
@Injectable()
export class AutomaticUpdatesService implements OnModuleDestroy {
  private readonly logger = new Logger(AutomaticUpdatesService.name);
  private readonly stopping = new AbortController();
  private running: Promise<void> | null = null;

  constructor(
    private readonly repository: AutomaticUpdatesRepository,
    private readonly settings: AutomaticUpdateSettingsService,
    private readonly updates: DockerContainerUpdateService,
    private readonly activity: ContainerActivityService,
    private readonly features: FeatureFlagsService,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
  ) {}

  onModuleDestroy() {
    this.stopping.abort();
  }

  /** Looks at every chosen container once, or joins the run that is going on. */
  run(taskName: string): Promise<void> {
    this.running ??= this.runOnce(taskName, new Date()).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async runOnce(taskName: string, now: Date) {
    await this.repository.forgetOtherHosts((id) => this.hosts.isKnown(id));
    const rows = await this.repository.enabled();
    if (rows.length === 0) return;
    const hosts = (await this.hosts.list()).filter(
      ({ id, state }) =>
        state === 'connected' && rows.some(({ hostId }) => hostId === id),
    );
    const failures = await Promise.all(
      hosts.map(({ id, name }) =>
        this.runHost(
          id,
          rows.filter(({ hostId }) => hostId === id),
          taskName,
          now,
        ).then((containers) =>
          containers.map((container) => `${container} (${name})`),
        ),
      ),
    );
    const failed = failures.flat();
    if (failed.length > 0)
      throw new Error(
        `These containers were not updated: ${failed.join(', ')}. The page of each says why.`,
      );
  }

  /** Answers the names of the containers whose update did not end well. */
  private async runHost(
    hostId: string,
    rows: ContainerAutomaticUpdate[],
    taskName: string,
    now: Date,
  ): Promise<string[]> {
    const failed: string[] = [];
    try {
      const followed = await this.follow(
        rows,
        await this.settings.containersOf(hostId),
      );
      if (followed.length === 0) return failed;
      const newest = await this.newestImages(hostId, followed, now);
      for (const { row, container } of followed) {
        const image = newest?.get(container.id);
        const digest = image && (await this.dueDigest(row, image, now));
        if (!digest || !(await this.isStillWanted(row))) continue;
        const result = await this.attempt(row, container, digest, {
          taskName,
          now,
        });
        if (result === 'host-ended') return failed;
        if (result !== null && result !== 'updated')
          failed.push(row.containerName);
      }
    } catch (error) {
      if (!this.stopping.signal.aborted)
        this.logger.warn(
          `Automatic updates on Docker host ${hostId} ended early: ${getErrorMessage(error)}`,
        );
    }
    return failed;
  }

  /**
   * Finds the container of each choice. One that was renamed outside Rebroid
   * is followed, and the choice of one that is gone is forgotten.
   */
  private async follow(
    rows: readonly ContainerAutomaticUpdate[],
    containers: readonly PlatformContainer[],
  ): Promise<FollowedContainer[]> {
    const followed: FollowedContainer[] = [];
    for (const row of rows) {
      const named = containers.find(({ names }) =>
        names.includes(row.containerName),
      );
      if (named) {
        followed.push({ row, container: named });
        continue;
      }
      const container = containers.find(({ id }) => id === row.containerId);
      const name = container && ownNameOf(container);
      // An update was cut short. Somebody has to put the container right first.
      if (name && leftoverName.test(name)) continue;
      if (!name || rows.some(({ containerName }) => containerName === name)) {
        await this.repository.forget(row);
        continue;
      }
      await this.repository.rename(row, name);
      followed.push({ row: { ...row, containerName: name }, container });
    }
    return followed;
  }

  /** Null when the agent of the host cannot ask a registry. */
  private async newestImages(
    hostId: string,
    followed: readonly FollowedContainer[],
    now: Date,
  ) {
    try {
      return await this.updates.newestImages(
        hostId,
        followed.map(({ container }) => container.id),
      );
    } catch (error) {
      if (!isUnsupported(error)) throw error;
      for (const { row } of followed)
        await this.noteUnchecked(row, now, outdatedAgent);
      return null;
    }
  }

  /** Notes what the registry said. Answers the digest to update to when it is time for it. */
  private async dueDigest(
    row: ContainerAutomaticUpdate,
    image: NewestImage,
    now: Date,
  ): Promise<string | null> {
    const checked = { checkedAt: now, message: null };
    const nothingNewer = {
      ...checked,
      candidateDigest: null,
      candidateSeenAt: null,
    };
    switch (image.state) {
      case 'unanswered':
        await this.noteUnchecked(row, now, null);
        return null;
      case 'no-updates':
        await this.repository.note(row, {
          ...nothingNewer,
          result: 'skipped',
          message: image.reason,
        });
        return null;
      case 'current':
        await this.repository.note(row, {
          ...nothingNewer,
          attemptedDigest: null,
          result: 'current',
        });
        return null;
    }
    const { digests } = image;
    const { attemptedDigest, candidateDigest, candidateSeenAt } = row;
    if (attemptedDigest !== null && digests.includes(attemptedDigest)) {
      await this.repository.note(row, { checkedAt: now });
      return null;
    }
    const isKnown =
      candidateDigest !== null &&
      candidateSeenAt !== null &&
      digests.includes(candidateDigest);
    const digest = isKnown ? candidateDigest : digests[0];
    const seenAt = isKnown ? candidateSeenAt : now;
    await this.repository.note(row, {
      ...checked,
      candidateDigest: digest,
      candidateSeenAt: seenAt,
      result: 'waiting',
    });
    const age = now.getTime() - seenAt.getTime();
    return row.delayDays === 0 || age + toleranceMs >= row.delayDays * dayMs
      ? digest
      : null;
  }

  private noteUnchecked(
    row: ContainerAutomaticUpdate,
    now: Date,
    message: string | null,
  ) {
    return this.repository.note(
      row,
      isUnresolved(row)
        ? { checkedAt: now }
        : { checkedAt: now, result: 'unchecked', message },
    );
  }

  /** The updates before it may have taken an hour. */
  private async isStillWanted(row: ContainerAutomaticUpdate) {
    this.stopping.signal.throwIfAborted();
    return (
      this.features.isEnabled(DOCKER_FEATURE) &&
      !!(await this.repository.find(row))?.enabled
    );
  }

  /** Null when nothing was started, because the container is not in a state for it. */
  private async attempt(
    row: ContainerAutomaticUpdate,
    container: PlatformContainer,
    digest: string,
    { taskName, now }: { taskName: string; now: Date },
  ): Promise<AttemptResult | 'host-ended' | null> {
    const { hostId } = row;
    const running = this.repository.begin(row);
    const report = (result: AttemptResult, containerId = container.id) => {
      this.activity.report({
        action: 'update',
        outcome: outcomes[result],
        result,
        hostId,
        containerId,
        containerName: running.containerName,
        taskName,
        at: new Date().toISOString(),
      });
      return result;
    };
    try {
      // Before it starts, so that nothing that happens on the way makes it start twice.
      await this.repository.note(running, {
        containerId: container.id,
        attemptedDigest: digest,
        result: 'updating',
      });
      let id: string;
      try {
        ({ id } = await this.updates.start(hostId, container.id));
      } catch (error) {
        if (isLost(error)) return report('uncertain');
        const isHostEnded = endsHost(error);
        await this.repository.note(running, {
          attemptedDigest: row.attemptedDigest,
          ...(isHostEnded
            ? { result: 'waiting' }
            : { result: 'skipped', message: publicFailureMessage(error) }),
        });
        return isHostEnded ? 'host-ended' : null;
      }
      const update = await followUpdate(
        () => this.updates.progress(hostId, id),
        this.stopping.signal,
      );
      if (!update) return report('uncertain');
      const result = await this.noteEnd(running, container, update, now);
      return result && report(result, update.containerId);
    } finally {
      this.repository.finish(running);
    }
  }

  private async noteEnd(
    running: ContainerKey,
    container: PlatformContainer,
    { phase, containerId, message }: ContainerUpdate,
    now: Date,
  ): Promise<AttemptResult | null> {
    if (phase === 'updated' || phase === 'unchanged') {
      const isUpdated = phase === 'updated';
      await this.repository.note(running, {
        containerId,
        candidateDigest: null,
        candidateSeenAt: null,
        attemptedDigest: null,
        checkedAt: now,
        result: isUpdated ? 'updated' : 'current',
        message,
      });
      return isUpdated ? 'updated' : null;
    }
    if (phase === 'restored') {
      await this.repository.note(running, { result: 'rolled-back', message });
      return 'rolled-back';
    }
    const isUntouched = await this.isUntouched(running, container);
    await this.repository.note(running, {
      result: 'failed',
      message,
      // Such as a pull that broke off, which may work the next time.
      ...(isUntouched ? { attemptedDigest: null } : {}),
    });
    return 'failed';
  }

  /** Whether a container is still there as it was, under its name. */
  private async isUntouched(
    { hostId, containerName }: ContainerKey,
    before: PlatformContainer,
  ): Promise<boolean> {
    try {
      const { container } = await this.settings.read(hostId, before.id);
      return (
        container.names.includes(containerName) &&
        container.state === before.state
      );
    } catch {
      return false;
    }
  }
}

const outcomes = {
  updated: 'succeeded',
  'rolled-back': 'failed',
  failed: 'failed',
  uncertain: 'uncertain',
} as const satisfies Record<AttemptResult, string>;
