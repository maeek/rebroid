import type Dockerode from 'dockerode';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { EngineError } from '../contracts/engine-error';
import type {
  ContainerEdit,
  EngineContainerUpdate,
} from '../contracts/engine-ports';
import { taggedReference } from '../contracts/image-reference';
import { replacementNames } from '../contracts/replacement-names';
import { dockerResource } from '../engine/docker-mutation-queue';
import { getErrorMessage } from '../engine/error-message';
import type { LocalEngine } from '../engine/local-engine';
import { engineLogger } from '../log';
import { recreationFailure, type ContainerEdits } from './container-edits';
import {
  containerNameOf,
  isSameImage,
  partnersRefusal,
  replacementRefusal,
} from './container-recreation';
import {
  replacementOf,
  type ContainerReplacement,
} from './container-replacement';
import { createContainer } from './create-container';
import type { ImagePulls } from './image-pulls';

const maxActiveUpdates = 64;
const maxFinishedUpdates = 256;
const stopAnswerMarginMs = 15_000;

export interface UpdateChecks {
  pollMs: number;
  /** How long a container without a health check has to stay up. */
  steadyMs: number;
  /** How long one with a health check may take to become healthy, whatever its check says. */
  healthyWithinMs: number;
  /** The time between two attempts to put the old container back. */
  retryMs: number;
}

const defaultChecks: UpdateChecks = {
  pollMs: 1_000,
  steadyMs: 8_000,
  healthyWithinMs: 15 * 60_000,
  retryMs: 2_000,
};
const restoreAttempts = 5;

/** What the engine uses for a check that does not say it, in nanoseconds. */
const healthDefaults = { time: 30e9, retries: 3 };

/** When a container that keeps failing its check is called unhealthy at the latest. */
const healthLimitMs = ({
  Healthcheck,
}: Dockerode.ContainerInspectInfo['Config']) => {
  const { Interval, Timeout, Retries, StartPeriod } = Healthcheck ?? {};
  const probe =
    (Interval || healthDefaults.time) + (Timeout || healthDefaults.time);
  return (
    ((StartPeriod ?? 0) + probe * ((Retries || healthDefaults.retries) + 1)) /
    1e6
  );
};

type RestartPolicy = Dockerode.HostRestartPolicy;
const noRestart: RestartPolicy = { Name: 'no' };

/** What was done to the old container, for whoever has to undo it. */
interface Touched {
  /** A stop was sent, and its end was not seen. */
  stopping: boolean;
  /** The policy it had, once it was taken away. */
  policy: RestartPolicy | null;
}

interface Undo {
  /** The id of the new container, or the name that finds it. */
  created: string;
  names: ReturnType<typeof replacementNames>;
  wasRunning: boolean;
  stopSeconds: number;
  touched: Touched;
  reason: unknown;
}

/** The new container did not stay up. Its message is shown. */
class NotWorkingError extends Error {}

type JobKind = 'update' | 'edit';

/** A container that is being replaced by another one. */
interface ReplacementJob {
  kind: JobKind;
  update: EngineContainerUpdate;
}

interface ReplacementRecipe {
  /** Builds the new container from the old one as it is then. */
  build(
    now: Dockerode.ContainerInspectInfo,
    name: string,
  ): ContainerReplacement;
  /** Looks at the new container before the old one is touched. */
  check?(created: Dockerode.Container): Promise<void>;
}

const refuse = (refusal: string | null) => {
  if (refusal !== null) throw new EngineError('conflict', refusal);
};

const busyMessages: Record<JobKind, string> = {
  update: 'This container is being updated. Wait until that has ended.',
  edit: 'This container is being edited. Wait until that has ended.',
};

/** The updates and edits of containers of one engine. They live as long as this process. */
export class ContainerUpdates {
  private isClosing = false;
  private readonly logger = engineLogger(ContainerUpdates.name);
  private readonly active = new Map<string, ReplacementJob>();
  private readonly finished = new Map<string, EngineContainerUpdate>();

  constructor(
    private readonly engine: LocalEngine,
    private readonly pulls: ImagePulls,
    private readonly edits: ContainerEdits,
    private readonly checks: UpdateChecks = defaultChecks,
  ) {
    engine.finishBeforeExit(() => this.close());
  }

  /**
   * Takes on nothing new and waits for what is between two containers now. A
   * pull is left, because nothing was changed yet.
   */
  private async close() {
    this.isClosing = true;
    while (
      [...this.active.values()].some(
        ({ update }) =>
          update.phase === 'replacing' || update.phase === 'checking',
      )
    )
      await delay(this.checks.pollMs);
  }

  private refuseWhileClosing() {
    if (this.isClosing)
      throw new EngineError(
        'refused',
        'Rebroid is stopping on this host, so nothing was changed.',
      );
  }

  /** Starts an update, or joins the running one of the same container. */
  async start(
    inspect: Dockerode.ContainerInspectInfo,
    stopSeconds: number,
    signal?: AbortSignal,
  ) {
    const joined = this.joinable(inspect.Id);
    if (joined) return joined;
    refuse(replacementRefusal(inspect, 'update'));
    await this.refusePartners(inspect, 'update', signal);
    return (
      this.joinable(inspect.Id) ??
      this.begin('update', inspect, (update) =>
        this.update(update, inspect, stopSeconds),
      )
    );
  }

  /** Starts an edit. It joins nothing, because its changes are its own. */
  async startEdit(
    inspect: Dockerode.ContainerInspectInfo,
    edit: ContainerEdit,
    stopSeconds: number,
    signal?: AbortSignal,
  ) {
    this.refuseWhileBusy(inspect.Id);
    const plan = await this.edits.planned(inspect, edit, signal);
    this.refuseWhileBusy(inspect.Id);
    return this.begin('edit', inspect, (update) =>
      this.replaceInTurn(update, inspect, stopSeconds, {
        build: plan.build,
        check: (created) => this.edits.expectImage(created, plan.imageId),
      }),
    );
  }

  private async refusePartners(
    inspect: Dockerode.ContainerInspectInfo,
    kind: JobKind,
    signal?: AbortSignal,
  ) {
    const containers = await this.edits.containers(signal);
    refuse(
      partnersRefusal(
        await this.edits.partners(inspect, containers, signal),
        kind,
      ),
    );
  }

  /** Why nothing else may be done with a container now, or null. */
  busyRefusal(containerId: string) {
    const job = this.runningOn(containerId);
    return job ? busyMessages[job.kind] : null;
  }

  refuseWhileBusy(containerId: string) {
    refuse(this.busyRefusal(containerId));
  }

  progress(id: string): EngineContainerUpdate {
    const update = this.active.get(id)?.update ?? this.finished.get(id);
    if (!update)
      throw new EngineError('not-found', 'This update was not found.');
    return { ...update };
  }

  private runningOn(containerId: string) {
    return [...this.active.values()].find(
      ({ update }) => update.containerId === containerId,
    );
  }

  private joinable(containerId: string) {
    const job = this.runningOn(containerId);
    if (!job) return null;
    if (job.kind === 'edit')
      throw new EngineError('conflict', busyMessages.edit);
    return { id: job.update.id };
  }

  private begin(
    kind: JobKind,
    inspect: Dockerode.ContainerInspectInfo,
    work: (update: EngineContainerUpdate) => Promise<void>,
  ) {
    this.refuseWhileClosing();
    if (this.active.size >= maxActiveUpdates)
      throw new EngineError('refused', 'Too many updates are running.');
    const update: EngineContainerUpdate = {
      id: randomUUID(),
      containerId: inspect.Id,
      name: containerNameOf(inspect),
      image: taggedReference(inspect.Config.Image),
      phase: 'queued',
      message: null,
    };
    this.active.set(update.id, { kind, update });
    void this.run(update, work);
    return { id: update.id };
  }

  private async run(
    update: EngineContainerUpdate,
    work: (update: EngineContainerUpdate) => Promise<void>,
  ) {
    const { containerId } = update;
    try {
      await work(update);
    } catch (error) {
      this.logger.warn(
        `Replacement ${update.id} of container ${containerId} failed: ${getErrorMessage(error, 'Unknown Docker error')}`,
      );
      update.phase = 'failed';
      update.message ??= recreationFailure(error, { changes: false }).message;
    } finally {
      this.active.delete(update.id);
      this.finished.set(update.id, update);
      if (this.finished.size > maxFinishedUpdates) {
        const [oldest] = this.finished.keys();
        this.finished.delete(oldest);
      }
    }
  }

  private async update(
    update: EngineContainerUpdate,
    inspect: Dockerode.ContainerInspectInfo,
    stopSeconds: number,
  ) {
    update.phase = 'pulling';
    const pull = await this.pulls.finishedPull(update.image);
    if (pull.phase === 'failed')
      throw new EngineError('failed', pull.message ?? undefined);
    const image = await this.edits.image(update.image);
    if (!image)
      throw new EngineError('failed', 'The pulled image is gone already.');
    if (isSameImage(image.id, inspect.Image)) {
      update.phase = 'unchanged';
      return;
    }
    const old = await this.edits.image(inspect.Image);
    if (old?.platform && image.platform && old.platform !== image.platform)
      throw new EngineError(
        'conflict',
        `This container runs an image for ${old.platform}, and the new one is for ${image.platform}. Nothing was changed.`,
      );
    await this.replaceInTurn(update, inspect, stopSeconds, {
      build: (now, name) =>
        replacementOf(now, old?.config ?? null, image.id, name),
    });
  }

  private replaceInTurn(
    update: EngineContainerUpdate,
    inspect: Dockerode.ContainerInspectInfo,
    stopSeconds: number,
    recipe: ReplacementRecipe,
  ) {
    return this.engine.mutate(
      async (freePlace) => {
        // It lasts, and changes nothing but this container.
        freePlace();
        await this.replace(update, inspect, stopSeconds, recipe);
      },
      `Replace container ${inspect.Id}`,
      {
        resources: [dockerResource.container(inspect.Id)],
        lastingResources: [
          dockerResource.container(inspect.Id),
          dockerResource.containerSwitch(inspect.Id),
        ],
      },
    );
  }

  private async replace(
    update: EngineContainerUpdate,
    seen: Dockerode.ContainerInspectInfo,
    stopSeconds: number,
    { build, check }: ReplacementRecipe,
  ) {
    const { docker } = this.engine;
    const { name } = update;
    const old = docker.getContainer(seen.Id);
    // A pull takes a while, and somebody may have changed the container since.
    const now = await old.inspect();
    if (now.Name !== seen.Name || now.State.Paused)
      throw new EngineError(
        'conflict',
        'This container was changed in the meantime, so nothing was done.',
      );
    await this.refusePartners(
      now,
      this.active.get(update.id)?.kind ?? 'update',
    );
    const wasRunning = now.State.Running;
    const names = replacementNames(name, update.id.slice(0, 8));

    this.refuseWhileClosing();
    update.phase = 'replacing';
    const touched: Touched = { stopping: false, policy: null };
    let createdId: string | null = null;
    try {
      const { create, connect } = build(now, names.created);
      // Its request holds the variables, so the engine's text about it is not logged.
      const created = await createContainer(docker, create).catch(
        (error: unknown) => {
          throw recreationFailure(error, { changes: true });
        },
      );
      createdId = created.id;
      await check?.(created);
      for (const { network, endpoint } of connect)
        await docker
          .getNetwork(network)
          .connect({ Container: created.id, EndpointConfig: endpoint });
      if (wasRunning) {
        touched.stopping = true;
        await this.stop(seen.Id, stopSeconds);
        touched.stopping = false;
      }
      await this.takePolicy(old, now, touched);
      await old.rename({ name: names.old });
      await created.rename({ name });
      if (wasRunning) {
        await created.start();
        update.phase = 'checking';
        await this.watch(created);
      }
      update.containerId = created.id;
    } catch (error) {
      await this.restore(update, seen, {
        // Its name of its own finds it when the answer to its creation was lost.
        created: createdId ?? names.created,
        names,
        wasRunning,
        stopSeconds,
        touched,
        reason: error,
      });
      return;
    }
    // Its volumes stay, because the new container uses them.
    await old.remove({ v: false }).catch((error: unknown) => {
      if (!this.engine.isDockerNotFound(error))
        update.message = `The old container could not be removed. It is called ${names.old}.`;
    });
    // Last, because whoever reads it stops asking.
    update.phase = 'updated';
  }

  /** Resolves when the container is off, however long it was given. */
  private async stop(id: string, stopSeconds: number) {
    await this.engine.streamDocker
      .getContainer(id)
      .stop({
        t: stopSeconds,
        abortSignal: AbortSignal.timeout(
          stopSeconds * 1_000 + stopAnswerMarginMs,
        ),
      })
      .catch((error: unknown) => {
        if (!this.engine.isDockerNotModified(error)) throw error;
      });
  }

  /**
   * The engine starts a container that always restarts together with itself,
   * and the old one would then write to the same volumes as the new one.
   */
  private async takePolicy(
    old: Dockerode.Container,
    { HostConfig }: Dockerode.ContainerInspectInfo,
    touched: Touched,
  ) {
    const policy = HostConfig.RestartPolicy;
    if (!policy?.Name || policy.Name === noRestart.Name) return;
    touched.policy = policy;
    await old.update({ RestartPolicy: noRestart }).catch((error: unknown) =>
      // It is removed in a moment, and an older Podman cannot change it.
      this.logger.warn(
        `Container ${old.id} keeps its restart policy: ${getErrorMessage(error, 'Unknown Docker error')}`,
      ),
    );
  }

  /** Waits until the new container is healthy, or has stayed up for a while. */
  private async watch(container: Dockerode.Container) {
    const startedAt = performance.now();
    for (;;) {
      await delay(this.checks.pollMs);
      const { State, RestartCount, Config } = await container.inspect();
      if (!State.Running || State.Restarting || RestartCount > 0)
        throw new NotWorkingError(
          `The new container stopped with exit code ${State.ExitCode}.`,
        );
      const health = State.Health?.Status ?? 'none';
      if (health === 'unhealthy')
        throw new NotWorkingError(
          'The new container failed its own health check.',
        );
      if (health === 'healthy') return;
      const watchedFor = performance.now() - startedAt;
      const enough =
        health === 'none'
          ? this.checks.steadyMs
          : Math.min(healthLimitMs(Config), this.checks.healthyWithinMs);
      if (watchedFor < enough) continue;
      if (State.Health?.FailingStreak)
        throw new NotWorkingError(
          'The new container kept failing its own health check.',
        );
      return;
    }
  }

  /** Every step looks at what is there first, so all of it can be tried again. */
  private async restore(
    update: EngineContainerUpdate,
    { Id }: Dockerode.ContainerInspectInfo,
    undo: Undo,
  ) {
    const { name } = update;
    const { names, reason } = undo;
    this.logger.warn(
      `Replacement ${update.id} of container ${Id} is undone: ${getErrorMessage(reason, 'Unknown Docker error')}`,
    );
    let leftover: string | null = null;
    for (let attempt = 1; ; attempt += 1) {
      try {
        leftover = await this.clearNew(name, undo);
        await this.putBack(this.engine.docker.getContainer(Id), name, undo);
        break;
      } catch (error) {
        if (attempt === restoreAttempts) {
          update.message = `The new container did not work, and the old one could not be put back. Look for ${names.old} or ${name}.`;
          throw error;
        }
        await delay(this.checks.retryMs);
      }
    }
    if (leftover) {
      // The service runs again, so there is time for another attempt.
      await delay(this.checks.retryMs);
      const isGone = await this.engine.docker
        .getContainer(undo.created)
        .remove({ v: false })
        .then(
          () => true,
          (error: unknown) => this.engine.isDockerNotFound(error),
        );
      if (isGone) leftover = null;
    }
    update.message = [
      reason instanceof NotWorkingError
        ? reason.message
        : recreationFailure(reason, { changes: false }).message,
      ...(leftover
        ? [`The new container could not be removed. It is called ${leftover}.`]
        : []),
    ].join(' ');
    update.phase = 'restored';
  }

  /**
   * Turns the new container off and removes it. It gets the same time to stop,
   * because it writes to the same volumes. Answers with its name when it stays.
   */
  private async clearNew(
    name: string,
    { created, names, stopSeconds }: Undo,
  ): Promise<string | null> {
    // Only what this update made. Another container may have the name by now.
    const found = await this.find(created);
    if (!found) return null;
    const container = this.engine.docker.getContainer(found.Id);
    if (found.State.Running)
      await this.stop(found.Id, stopSeconds).catch(() => undefined);
    try {
      await container.remove({ force: true, v: false });
      return null;
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) return null;
      const now = await container.inspect();
      if (now.State.Running) throw error;
      // It must not start with the engine and write beside the old one.
      await container
        .update({ RestartPolicy: noRestart })
        .catch(() => undefined);
      if (now.Name === `/${name}`)
        await container.rename({ name: names.created });
      return names.created;
    }
  }

  private async putBack(
    old: Dockerode.Container,
    name: string,
    { touched, wasRunning, stopSeconds }: Undo,
  ) {
    if (touched.stopping) {
      // The engine finishes a stop whose answer was lost, also after a start.
      await this.stop(old.id, stopSeconds);
      touched.stopping = false;
    }
    const now = await old.inspect();
    if (now.Name !== `/${name}`) await old.rename({ name });
    if (wasRunning && !now.State.Running) await old.start();
    const { policy } = touched;
    if (policy && now.HostConfig.RestartPolicy?.Name !== policy.Name)
      await old.update({ RestartPolicy: policy });
  }

  private async find(reference: string) {
    try {
      return await this.engine.docker.getContainer(reference).inspect();
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) return null;
      throw error;
    }
  }
}
