import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import {
  EngineError,
  isPinnedReference,
} from '@rebroid/engine-adapter/contracts';
import pLimit, { type LimitFunction } from 'p-limit';
import { abortable } from '../../common/abortable';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import {
  DOCKER_PLATFORM_IMAGES,
  type DockerPlatformImagesPort,
} from '../../docker/contracts/docker-platform-images.port';
import { isLocalHost } from '../hosts/docker-host-id';
import { remoteRead } from '../hosts/remote-answers';
import { normalizeImageReference } from '../images/utils/image-reference-match';
import {
  bareId,
  digestOf,
  namedIdOf,
  type RecordOf,
  type RegistryQuestion,
  type RegistryRecord,
} from './image-update-state';

/** Few at once on each host, because they share the engine's reads with every open page. */
const readsAtOnce = 4;
/** A registry that says nothing for this long counts as failed, so that the others get their turn. */
const readTimeoutMs = 10_000;
const checkTimeoutMs = 80_000;
/** An answer this new is not asked for again. */
const freshMs = 5 * 60_000;
/** A pull waits no longer than this until its result is noted. */
const noteTimeoutMs = 5_000;
const maxRecords = 2_000;

type Outcome = 'answered' | 'failed' | 'notReached';

export interface RegistryCheck {
  checked: number;
  failed: number;
  notReached: number;
}

interface HostRegistry {
  records: Map<string, RegistryRecord>;
  reading: Map<string, Promise<Outcome>>;
  limit: LimitFunction;
}

/** An agent that is older than updates. Every further answer would be the same. */
export const isUnsupported = (error: unknown) =>
  error instanceof Error &&
  error.cause instanceof EngineError &&
  error.cause.kind === 'unsupported';

/**
 * What the registries said about the names of images, by host and name. The
 * states of images and containers are derived from it whenever they are
 * listed, so a pull shows at once. A registry is asked only when somebody
 * wants to know, by the engine of the host, and the answers are kept until
 * Rebroid restarts.
 */
@Injectable()
export class ImageRegistryService implements OnModuleDestroy {
  private readonly registries = new Map<string, HostRegistry>();
  private readonly stopping = new AbortController();

  constructor(
    @Inject(DOCKER_PLATFORM_IMAGES)
    private readonly images: DockerPlatformImagesPort,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
  ) {}

  onModuleDestroy() {
    this.stopping.abort();
  }

  /** Looks up what is known about a name on a host. */
  recordsOf(hostId: string): RecordOf {
    const records = this.registries.get(hostId)?.records;
    return (reference) => records?.get(normalizeImageReference(reference));
  }

  /** What a check that has just ended learned about a name, or null when no registry answered. */
  newestDigestsOf(hostId: string, reference: string): readonly string[] | null {
    const { answer, failedAt } = this.recordsOf(hostId)(reference) ?? {};
    const isNew =
      answer &&
      failedAt === null &&
      Date.now() - answer.at < freshMs + checkTimeoutMs;
    return isNew && answer.digests.length > 0 ? answer.digests : null;
  }

  /**
   * Asks about each name once, one group after the other. In a group the names
   * nobody asked about yet come first and then the oldest answers, so that a
   * check goes on where the time of the last one was over.
   */
  async ask(
    hostId: string,
    groups: readonly (readonly RegistryQuestion[])[],
  ): Promise<RegistryCheck> {
    const registry = this.registryOf(hostId);
    const givenUp = new AbortController();
    const signal = AbortSignal.any([
      this.stopping.signal,
      givenUp.signal,
      AbortSignal.timeout(checkTimeoutMs),
    ]);
    const askedAt = ({ reference }: RegistryQuestion) => {
      const record = registry.records.get(normalizeImageReference(reference));
      return Math.max(record?.answer?.at ?? 0, record?.failedAt ?? 0);
    };
    const questions = new Map<string, RegistryQuestion>();
    for (const group of groups)
      for (const question of [...group].sort(
        (one, other) => askedAt(one) - askedAt(other),
      )) {
        const name = normalizeImageReference(question.reference);
        if (!questions.has(name)) questions.set(name, question);
      }
    try {
      const outcomes = await Promise.all(
        Array.from(questions, ([name, question]) =>
          registry.limit(() =>
            this.settle(hostId, registry, name, question, signal),
          ),
        ),
      );
      const count = (outcome: Outcome) =>
        outcomes.filter((one) => one === outcome).length;
      return {
        checked: count('answered') + count('failed'),
        failed: count('failed'),
        notReached: count('notReached'),
      };
    } finally {
      // After a failure the names that still wait are not asked about.
      givenUp.abort();
    }
  }

  /** Notes that a host has just pulled a name: what it has now is the registry's. */
  async notePull(hostId: string, reference: string): Promise<void> {
    if (isPinnedReference(reference)) return;
    try {
      const { Id, RepoDigests } = (await abortable(
        this.inspect(hostId, reference),
        AbortSignal.any([
          this.stopping.signal,
          AbortSignal.timeout(noteTimeoutMs),
        ]),
      )) as {
        Id: string;
        RepoDigests?: string[] | null;
      };
      this.remember(
        this.registryOf(hostId),
        normalizeImageReference(reference),
        {
          answer: {
            digests: (RepoDigests ?? []).map(digestOf),
            imageId: bareId(Id),
            at: Date.now(),
          },
          failedAt: null,
        },
      );
    } catch {
      // The next check finds out.
    }
  }

  private registryOf(hostId: string) {
    const registry = this.registries.get(hostId) ?? {
      records: new Map<string, RegistryRecord>(),
      reading: new Map<string, Promise<Outcome>>(),
      limit: pLimit(readsAtOnce),
    };
    this.registries.set(hostId, registry);
    return registry;
  }

  private async inspect(hostId: string, id: string): Promise<unknown> {
    const { inspect } = isLocalHost(hostId)
      ? await this.images.getPlatformImageDetails(id)
      : await remoteRead(
          this.hosts.remote(hostId).ports.images.inspect({ hostId, id }),
        );
    return inspect;
  }

  private readDigest(hostId: string, reference: string, signal: AbortSignal) {
    return isLocalHost(hostId)
      ? this.images.readRegistryDigest(reference, signal)
      : remoteRead(
          this.hosts
            .remote(hostId)
            .ports.images.registryDigest(hostId, reference, signal),
        );
  }

  /** Uses an answer that is still new, or joins a read that another check started. */
  private settle(
    hostId: string,
    registry: HostRegistry,
    name: string,
    question: RegistryQuestion,
    signal: AbortSignal,
  ): Outcome | Promise<Outcome> {
    const { answer, failedAt } = registry.records.get(name) ?? {};
    if (
      answer &&
      failedAt === null &&
      answer.imageId === namedIdOf(question) &&
      Date.now() - answer.at < freshMs
    )
      return 'answered';
    if (signal.aborted) return 'notReached';
    const running = registry.reading.get(name);
    if (running) return running;
    const read = this.read(hostId, registry, name, question, signal).finally(
      () => registry.reading.delete(name),
    );
    registry.reading.set(name, read);
    return read;
  }

  private async read(
    hostId: string,
    registry: HostRegistry,
    name: string,
    question: RegistryQuestion,
    signal: AbortSignal,
  ): Promise<Outcome> {
    try {
      const digest = await this.readDigest(
        hostId,
        question.reference,
        AbortSignal.any([signal, AbortSignal.timeout(readTimeoutMs)]),
      );
      this.remember(registry, name, {
        answer: {
          digests: [digest],
          imageId: namedIdOf(question),
          at: Date.now(),
        },
        failedAt: null,
      });
      return 'answered';
    } catch (error) {
      if (isUnsupported(error)) throw error;
      if (signal.aborted) return 'notReached';
      this.remember(registry, name, {
        answer: registry.records.get(name)?.answer ?? null,
        failedAt: Date.now(),
      });
      return 'failed';
    }
  }

  /** The names that were asked about longest ago are forgotten first. */
  private remember(
    { records }: HostRegistry,
    name: string,
    record: RegistryRecord,
  ) {
    records.delete(name);
    records.set(name, record);
    if (records.size <= maxRecords) return;
    const oldest = records.keys().next();
    if (!oldest.done) records.delete(oldest.value);
  }
}
