import type Dockerode from 'dockerode';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { EngineError } from '../contracts/engine-error';
import type { EngineContainerUpdate } from '../contracts/engine-ports';
import {
  isPinnedReference,
  taggedReference,
} from '../contracts/image-reference';
import { dockerResource } from '../engine/docker-mutation-queue';
import { getErrorMessage } from '../engine/error-message';
import type { LocalEngine } from '../engine/local-engine';
import { engineLogger } from '../log';
import { replacementOf } from './container-replacement';
import { engineFailure } from './engine-failure';
import type { ImagePulls } from './image-pulls';

const maxActiveUpdates = 64;
const maxFinishedUpdates = 256;
const swarmLabel = 'com.docker.swarm.service.id';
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

const refusalOf = (inspect: Dockerode.ContainerInspectInfo) => {
  const { Config, HostConfig, State } = inspect;
  if (Config.Labels?.[swarmLabel])
    return 'Docker Swarm runs this container. Update its service instead.';
  if (HostConfig.AutoRemove)
    return 'This container is removed when it stops, so it cannot be updated.';
  if (isPinnedReference(Config.Image))
    return 'This container uses one exact image, so there is nothing newer for it.';
  if (State.Paused) return 'This container is paused. Resume it first.';
  if (State.Restarting || State.Dead)
    return 'This container keeps failing. Stop it before you update it.';
  return null;
};

/** The updates of containers of one engine. They live as long as this process. */
export class ContainerUpdates {
  private readonly logger = engineLogger(ContainerUpdates.name);
  private readonly active = new Map<string, EngineContainerUpdate>();
  private readonly finished = new Map<string, EngineContainerUpdate>();

  constructor(
    private readonly engine: LocalEngine,
    private readonly pulls: ImagePulls,
    private readonly checks: UpdateChecks = defaultChecks,
  ) {}

  /** Starts an update, or joins the running one of the same container. */
  async start(
    inspect: Dockerode.ContainerInspectInfo,
    stopSeconds: number,
    signal?: AbortSignal,
  ) {
    const running = () =>
      [...this.active.values()].find(
        ({ containerId }) => containerId === inspect.Id,
      );
    const joined = running();
    if (joined) return { id: joined.id };
    const refusal = refusalOf(inspect);
    if (refusal) throw new EngineError('conflict', refusal);
    const partners = await this.partnersOf(inspect, signal);
    if (partners.length > 0)
      throw new EngineError(
        'conflict',
        `Other containers use the network of this one: ${partners.join(', ')}. Update them together, with the tool that created them.`,
      );
    const again = running();
    if (again) return { id: again.id };
    if (this.active.size >= maxActiveUpdates)
      throw new EngineError('refused', 'Too many updates are running.');
    const update: EngineContainerUpdate = {
      id: randomUUID(),
      containerId: inspect.Id,
      name: inspect.Name.replace(/^\//, ''),
      image: taggedReference(inspect.Config.Image),
      phase: 'queued',
      message: null,
    };
    this.active.set(update.id, update);
    void this.run(update, inspect, stopSeconds);
    return { id: update.id };
  }

  progress(id: string): EngineContainerUpdate {
    const update = this.active.get(id) ?? this.finished.get(id);
    if (!update)
      throw new EngineError('not-found', 'This update was not found.');
    return { ...update };
  }

  /** They would lose their network, because they name this container by its id. */
  private async partnersOf(
    { Id, Name }: Dockerode.ContainerInspectInfo,
    signal?: AbortSignal,
  ) {
    const references = [Id, Name.replace(/^\//, '')].map(
      (one) => `container:${one}`,
    );
    const rows = await this.engine.read(
      (abortSignal) =>
        this.engine.docker.listContainers({ all: true, abortSignal }),
      'List containers that share a network',
      { signal },
    );
    return rows
      .filter(({ HostConfig }) => references.includes(HostConfig?.NetworkMode))
      .map(({ Id: id, Names }) => Names[0]?.slice(1) ?? id.slice(0, 12));
  }

  private async run(
    update: EngineContainerUpdate,
    inspect: Dockerode.ContainerInspectInfo,
    stopSeconds: number,
  ) {
    try {
      update.phase = 'pulling';
      const pull = await this.pulls.finishedPull(update.image);
      if (pull.phase === 'failed')
        throw new EngineError('failed', pull.message ?? undefined);
      const image = await this.engine.read(
        () => this.engine.docker.getImage(update.image).inspect(),
        `Inspect image ${update.image}`,
      );
      if (image.Id === inspect.Image) {
        update.phase = 'unchanged';
        return;
      }
      const old = await this.imageConfig(inspect.Image);
      await this.engine.mutate(
        async (freePlace) => {
          // It lasts, and changes nothing but this container.
          freePlace();
          await this.replace(update, inspect, old, image.Id, stopSeconds);
        },
        `Update container ${inspect.Id}`,
        {
          resources: [dockerResource.container(inspect.Id)],
          lastingResources: [
            dockerResource.container(inspect.Id),
            dockerResource.containerSwitch(inspect.Id),
          ],
        },
      );
    } catch (error) {
      this.logger.warn(
        `Update ${update.id} of container ${inspect.Id} failed: ${getErrorMessage(error, 'Unknown Docker error')}`,
      );
      update.phase = 'failed';
      update.message ??= failureMessage(error);
    } finally {
      this.active.delete(update.id);
      this.finished.set(update.id, update);
      if (this.finished.size > maxFinishedUpdates) {
        const [oldest] = this.finished.keys();
        this.finished.delete(oldest);
      }
    }
  }

  private async imageConfig(id: string) {
    try {
      const { Config } = await this.engine.read(
        () => this.engine.docker.getImage(id).inspect(),
        `Inspect image ${id}`,
      );
      return Config as Partial<Dockerode.ContainerInspectInfo['Config']>;
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) return null;
      throw error;
    }
  }

  private async replace(
    update: EngineContainerUpdate,
    seen: Dockerode.ContainerInspectInfo,
    oldImage: Partial<Dockerode.ContainerInspectInfo['Config']> | null,
    imageId: string,
    stopSeconds: number,
  ) {
    const { docker, streamDocker } = this.engine;
    const { name } = update;
    const old = docker.getContainer(seen.Id);
    // The pull took a while, and somebody may have changed the container since.
    const now = await old.inspect();
    if (now.Name !== seen.Name || now.State.Paused)
      throw new EngineError(
        'conflict',
        'This container was changed during the update. Nothing was updated.',
      );
    const wasRunning = now.State.Running;
    const mark = update.id.slice(0, 8);
    const newName = `${name.slice(0, 100)}-update-${mark}`;
    const oldName = `${name.slice(0, 100)}-before-${mark}`;

    update.phase = 'replacing';
    let createdId: string | null = null;
    try {
      const { create, connect } = replacementOf(
        now,
        oldImage,
        imageId,
        newName,
      );
      const created = await docker.createContainer(create);
      createdId = created.id;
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
      `Update ${update.id} of container ${Id} is undone: ${getErrorMessage(reason, 'Unknown Docker error')}`,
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
      update.message = `The update failed, and the old container could not be put back. Look for ${oldName} or ${name}.`;
      throw error;
    }
    update.phase = 'restored';
    update.message =
      reason instanceof NotWorkingError
        ? reason.message
        : failureMessage(reason);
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

const failureMessage = (error: unknown) => {
  const failure = engineFailure(error, {
    changes: false,
    missing: 'A network, volume or image of this container no longer exists.',
    refused: 'The container engine refused the new container.',
  });
  return failure instanceof EngineError && failure.message
    ? failure.message
    : 'The container engine could not replace this container.';
};
