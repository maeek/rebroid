import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
  type MockInstance,
} from 'vitest';
import { Logger } from '@nestjs/common';
import { markEngineUnavailable } from '../../common/errors/engine-unavailable';
import { publicFailureMessage } from '../../common/errors/public-failure-message';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import type { DockerImageRuntimePort } from '../../docker/contracts/docker-image-runtime.port';
import type { DockerPlatformImagesPort } from '../../docker/contracts/docker-platform-images.port';
import type { PlatformImage } from '../../docker/docker.types';
import { ScheduledTaskActionsService } from '../../scheduled-tasks/services/scheduled-task-actions.service';
import { findWorkspaceImage, startImageOf } from '../catalog/workspace-images';
import { openWorkspaceWorld } from '../testing/workspace-world';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';
import { ContainerWorkspacesScheduledTaskActions } from './container-workspaces-scheduled-task-actions';
import { WorkspaceImageMaintenance } from './workspace-image-maintenance.service';
import { WorkspaceImagesInUse } from './workspace-images-in-use';
import { jobLogRecorder } from '../../job-log/testing/job-log-recorder';

const firefox = findWorkspaceImage('firefox')!;
const digest = (character: string) => `sha256:${character.repeat(64)}`;
const engineAway = () => {
  const error = new RequestRejectedError(
    'unavailable',
    'Docker is not reachable.',
  );
  markEngineUnavailable(error);
  return error;
};

/** The images on the engine, as the Images page reads them. */
class FakePlatformImages {
  readonly images = new Map<string, Partial<PlatformImage>>();
  /** The images that a container has. */
  readonly inContainers = new Set<string>();
  readonly refuses = new Map<string, Error>();
  silent = false;

  put(id: string, image: Partial<PlatformImage>) {
    this.images.set(id, {
      id,
      managed: false,
      repoTags: [],
      repoDigests: [],
      ...image,
    });
  }

  async listPlatformImages() {
    if (this.silent) throw engineAway();
    return [...this.images.values()];
  }

  async getPlatformImageDetails(id: string) {
    const image = this.images.get(id);
    if (!image) throw new RequestRejectedError('not_found', 'No such image.');
    return { image, relatedContainers: this.inContainers.has(id) ? [{}] : [] };
  }

  async removePlatformImage(id: string, force?: boolean) {
    expect(force).toBeUndefined();
    const refusal = this.refuses.get(id);
    if (refusal) throw refusal;
    this.images.delete(id);
    return { id, removed: true };
  }
}

const openMaintenance = async () => {
  const world = await openWorkspaceWorld();
  const platformImages = new FakePlatformImages();
  const inUse = new WorkspaceImagesInUse(
    world.offered,
    world.templateRows,
    world.rows,
  );
  const registry = new ScheduledTaskActionsService(
    world.features,
    jobLogRecorder().log,
  );
  new ContainerWorkspacesScheduledTaskActions(
    registry,
    new WorkspaceImageMaintenance(
      inUse,
      world.templateRows,
      world.runtime,
      world.features,
      platformImages as unknown as DockerPlatformImagesPort,
      world.images as unknown as DockerImageRuntimePort,
      world.disk,
      world.admission,
    ),
  );
  return {
    ...world,
    platformImages,
    inUse,
    registry,
    clean: () => registry.run('clean_workspace_images', null, 'Clean'),
    download: () => registry.run('download_workspace_images', null, 'Download'),
  };
};

let world: Awaited<ReturnType<typeof openMaintenance>>;
let warn: MockInstance;
beforeEach(async () => {
  warn = vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
  world = await openMaintenance();
});
afterEach(async () => {
  await world.close();
});

it('adds a cleanup that is on and a download that is off', () => {
  expect(
    world.registry
      .predefinedTasks()
      .map(({ key, enabled, actionType }) => [key, enabled, actionType]),
  ).toEqual([
    ['clean-old-workspace-images', true, 'clean_workspace_images'],
    ['download-workspace-images', false, 'download_workspace_images'],
  ]);
});

it('does nothing while containers are off', async () => {
  world.platformImages.put('old', {
    repoDigests: [`linuxserver/firefox@${digest('1')}`],
  });
  world.setFeature(CONTAINER_WORKSPACES_FEATURE, false);

  expect(world.registry.listActions()).toEqual([]);
  await expect(world.clean()).rejects.toThrow();
  await expect(world.download()).rejects.toThrow();
  expect(world.platformImages.images.size).toBe(1);
  expect(world.images.pulled).toEqual([]);
});

describe('cleaning old images', () => {
  it('removes what an earlier release left and nothing else', async () => {
    const { platformImages } = world;
    const old = (character: string, repository = 'linuxserver/firefox') => ({
      repoDigests: [`${repository}@${digest(character)}`],
    });
    platformImages.put('old', old('1'));
    platformImages.put('old-podman', old('2', 'docker.io/linuxserver/firefox'));
    platformImages.put('offered', {
      repoDigests: [startImageOf(firefox).reference],
    });
    platformImages.put('tagged', {
      ...old('3'),
      repoTags: ['linuxserver/firefox:latest'],
    });
    platformImages.put('built', { ...old('4'), managed: true });
    platformImages.put('foreign', old('5', 'example.com/linuxserver/firefox'));
    platformImages.put('shared', {
      repoDigests: [...old('6').repoDigests, `mine/firefox@${digest('6')}`],
    });
    platformImages.put('nameless', {});
    platformImages.put('started', old('7'));
    platformImages.inContainers.add('started');

    await expect(world.clean()).resolves.toEqual({
      removed: ['old', 'old-podman'],
    });
    expect([...platformImages.images.keys()]).toEqual([
      'offered',
      'tagged',
      'built',
      'foreign',
      'shared',
      'nameless',
      'started',
    ]);
  });

  it('keeps an older image that a template or a running workspace uses', async () => {
    const pinned = `linuxserver/firefox@${digest('1')}`;
    await world.addTemplate({
      name: 'Pinned',
      enabled: false,
      image: { source: 'own', reference: pinned },
    });
    await world.addStopped(undefined, {
      desiredState: 'running',
      imageDigest: digest('2'),
    });
    await world.addStopped(undefined, { imageDigest: digest('3') });
    for (const character of ['1', '2', '3'])
      world.platformImages.put(character, {
        repoDigests: [`linuxserver/firefox@${digest(character)}`],
      });

    await expect(world.clean()).resolves.toEqual({ removed: ['3'] });
  });

  it('answers that there was nothing to do', async () => {
    await expect(world.clean()).resolves.toEqual({ removed: [] });
  });

  it('goes on after a refusal and then fails', async () => {
    const { platformImages } = world;
    for (const character of ['1', '2', '3'])
      platformImages.put(character, {
        repoDigests: [`linuxserver/firefox@${digest(character)}`],
      });
    platformImages.refuses.set(
      '1',
      new RequestRejectedError('conflict', 'It is still used.'),
    );
    platformImages.refuses.set(
      '2',
      new RequestRejectedError('not_found', 'No such image.'),
    );

    const error: unknown = await world.clean().catch((thrown) => thrown);
    expect(publicFailureMessage(error)).toBe(
      'Docker did not remove every old container image. Removed: 1, not removed: 1.',
    );
    expect(platformImages.images.has('3')).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('stops when the engine is silent', async () => {
    const { platformImages } = world;
    platformImages.silent = true;
    await expect(world.clean()).rejects.toThrow('Docker is not reachable.');

    platformImages.silent = false;
    for (const character of ['1', '2'])
      platformImages.put(character, {
        repoDigests: [`linuxserver/firefox@${digest(character)}`],
      });
    platformImages.refuses.set('1', engineAway());
    await expect(world.clean()).rejects.toThrow('Docker is not reachable.');
    expect(platformImages.images.size).toBe(2);
  });
});

describe('downloading images', () => {
  const browser = startImageOf(findWorkspaceImage('browser')!).reference;

  it('pulls what the enabled templates need and the engine lacks, once each', async () => {
    await world.addTemplate({
      name: 'Firefox',
      image: { source: 'catalogue', id: 'firefox' },
    });
    await world.addTemplate({
      name: 'Firefox again',
      image: { source: 'catalogue', id: 'firefox' },
    });
    await world.addTemplate({
      name: 'Off',
      enabled: false,
      image: { source: 'own', reference: 'example.com/off:1' },
    });
    world.images.present.add(browser);

    await expect(world.download()).resolves.toEqual({
      downloaded: [startImageOf(firefox).reference],
    });
    expect(world.images.pulled).toEqual([startImageOf(firefox).reference]);
    // Asked only for what is written.
    expect(world.disk.asked).toHaveLength(1);

    await expect(world.download()).resolves.toEqual({ downloaded: [] });
    expect(world.images.pulled).toHaveLength(1);
  });

  it('goes on after an image that cannot be downloaded and then fails', async () => {
    await world.addTemplate({
      name: 'Firefox',
      image: { source: 'catalogue', id: 'firefox' },
    });
    world.images.failure = new Error('manifest unknown');

    const error: unknown = await world.download().catch((thrown) => thrown);
    expect(publicFailureMessage(error)).toBe(
      'Not every container image could be downloaded. Downloaded: 0, failed: 2.',
    );
    expect(world.images.pulled).toHaveLength(2);
  });

  it.each([
    [
      'the engine is silent',
      () => (world.images.failure = engineAway()),
      1,
      'Docker is not reachable.',
    ],
    [
      'the disk is full',
      () => (world.disk.full = true),
      0,
      'The server disk is low.',
    ],
  ])('stops when %s', async (_reason, arrange, pulls, message) => {
    await world.addTemplate({
      name: 'Firefox',
      image: { source: 'catalogue', id: 'firefox' },
    });
    arrange();
    await expect(world.download()).rejects.toThrow(message);
    expect(world.images.pulled).toHaveLength(pulls);
  });

  it('stops when containers are turned off meanwhile', async () => {
    let finishPull = (): void => undefined;
    world.images.hold = new Promise<void>((resolve) => {
      finishPull = resolve;
    });
    await world.addTemplate({
      name: 'Firefox',
      image: { source: 'catalogue', id: 'firefox' },
    });
    const running = world.download();
    while (world.images.pulled.length === 0)
      await new Promise((resolve) => setImmediate(resolve));

    world.setFeature(CONTAINER_WORKSPACES_FEATURE, false);

    await expect(running).rejects.toThrow('turned off');
    expect(world.images.pulled).toHaveLength(1);
    finishPull();
  });

  it('waits for a restore like every other change', async () => {
    await world.admission.close();
    await expect(world.download()).rejects.toThrow();
    expect(world.images.pulled).toEqual([]);
  });
});
