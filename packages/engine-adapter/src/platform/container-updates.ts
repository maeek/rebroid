import type Dockerode from 'dockerode';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { EngineError } from '../contracts/engine-error';
import type {
  ContainerEdit,
  EngineContainerUpdate,
} from '../contracts/engine-ports';
import { taggedReference } from '../contracts/image-reference';
import { dockerResource } from '../engine/docker-mutation-queue';
import { getErrorMessage } from '../engine/error-message';
import type { LocalEngine } from '../engine/local-engine';
import { engineLogger } from '../log';
import { recreationFailure, type ContainerEdits } from './container-edits';
import {
  containerNameOf,
  partnersRefusal,
  replacementRefusal,
} from './container-recreation';
import {
  replacementOf,
  type ContainerReplacement,
} from './container-replacement';
import type { ImagePulls } from './image-pulls';

const maxActiveUpdates = 64;
const maxFinishedUpdates = 256;
const stopAnswerMarginMs = 15_000;

export interface UpdateChecks {
  pollMs: number;
  /** How long a container without a health check has to stay up. */
  steadyMs: number;
  /** How long one with a health check may take to become healthy. */
  healthyWithinMs: number;
}

const defaultChecks: UpdateChecks = {
  pollMs: 1_000,
  steadyMs: 8_000,
  healthyWithinMs: 90_000,
};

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
  private readonly logger = engineLogger(ContainerUpdates.name);
  private readonly active = new Map<string, ReplacementJob>();
  private readonly finished = new Map<string, EngineContainerUpdate>();

  constructor(
    private readonly engine: LocalEngine,
    private readonly pulls: ImagePulls,
    private readonly edits: ContainerEdits,
    private readonly checks: UpdateChecks = defaultChecks,
  ) {}

  /** Starts an update, or joins the running one of the same container. */
  async start(
    inspect: Dockerode.ContainerInspectInfo,
    stopSeconds: number,
    signal?: AbortSignal,
  ) {
    const joined = this.joinable(inspect.Id);
    if (joined) return joined;
    refuse(replacementRefusal(inspect, 'update'));
    refuse(
      partnersRefusal(inspect, await this.edits.containers(signal), 'update'),
    );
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
    if (image.id === inspect.Image) {
      update.phase = 'unchanged';
      return;
    }
    const old = await this.edits.image(inspect.Image);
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
    const { docker, streamDocker } = this.engine;
    const { name } = update;
    const old = docker.getContainer(seen.Id);
    // A pull takes a while, and somebody may have changed the container since.
    const now = await old.inspect();
    if (now.Name !== seen.Name || now.State.Paused)
      throw new EngineError(
        'conflict',
        'This container was changed in the meantime, so nothing was done.',
      );
    const wasRunning = now.State.Running;
    const mark = update.id.slice(0, 8);
    const newName = `${name.slice(0, 100)}-update-${mark}`;
    const oldName = `${name.slice(0, 100)}-before-${mark}`;

    update.phase = 'replacing';
    let createdId: string | null = null;
    try {
      const { create, connect } = build(now, newName);
      // Its request holds the variables, so the engine's text about it is not logged.
      const created = await docker
        .createContainer(create)
        .catch((error: unknown) => {
          throw recreationFailure(error, { changes: true });
        });
      createdId = created.id;
      await check?.(created);
      for (const { network, endpoint } of connect)
        await docker
          .getNetwork(network)
          .connect({ Container: created.id, EndpointConfig: endpoint });
      if (wasRunning)
        await streamDocker
          .getContainer(seen.Id)
          .stop({
            t: stopSeconds,
            abortSignal: AbortSignal.timeout(
              stopSeconds * 1_000 + stopAnswerMarginMs,
            ),
          })
          .catch((error: unknown) => {
            if (!this.engine.isDockerNotModified(error)) throw error;
          });
      await old.rename({ name: oldName });
      await created.rename({ name });
      if (wasRunning) {
        await created.start();
        update.phase = 'checking';
        await this.watch(created);
      }
      update.containerId = created.id;
    } catch (error) {
      await this.restore(
        update,
        seen,
        // Its name of its own finds it when the answer to its creation was lost.
        createdId ?? newName,
        oldName,
        wasRunning,
        error,
      );
      return;
    }
    // Its volumes stay, because the new container uses them.
    await old.remove({ v: false }).catch((error: unknown) => {
      if (!this.engine.isDockerNotFound(error))
        update.message = `The old container could not be removed. It is called ${oldName}.`;
    });
    // Last, because whoever reads it stops asking.
    update.phase = 'updated';
  }

  /** Waits until the new container is healthy, or has stayed up for a while. */
  private async watch(container: Dockerode.Container) {
    const startedAt = performance.now();
    for (;;) {
      await delay(this.checks.pollMs);
      const { State, RestartCount } = await container.inspect();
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
        health === 'none' ? this.checks.steadyMs : this.checks.healthyWithinMs;
      if (watchedFor >= enough) return;
    }
  }

  private async restore(
    update: EngineContainerUpdate,
    { Id }: Dockerode.ContainerInspectInfo,
    created: string,
    oldName: string,
    wasRunning: boolean,
    reason: unknown,
  ) {
    const { docker } = this.engine;
    const { name } = update;
    this.logger.warn(
      `Replacement ${update.id} of container ${Id} is undone: ${getErrorMessage(reason, 'Unknown Docker error')}`,
    );
    try {
      const old = docker.getContainer(Id);
      // Only what this update made. Another container may have the name by now.
      if (await this.find(created))
        await docker.getContainer(created).remove({ force: true, v: false });
      const now = await old.inspect();
      if (now.Name !== `/${name}`) await old.rename({ name });
      if (wasRunning && !now.State.Running) await old.start();
    } catch (error) {
      update.message = `The new container did not work, and the old one could not be put back. Look for ${oldName} or ${name}.`;
      throw error;
    }
    update.phase = 'restored';
    update.message =
      reason instanceof NotWorkingError
        ? reason.message
        : recreationFailure(reason, { changes: false }).message;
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
