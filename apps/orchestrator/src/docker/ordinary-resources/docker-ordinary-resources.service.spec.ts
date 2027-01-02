import type { ConfigService } from '@nestjs/config';
import type { ContainerMountInput } from '@rebroid/core/contracts/docker';
import {
  LOCAL_ENGINE_HOST,
  resourceLabels,
} from '@rebroid/engine-adapter/contracts';
import {
  fakeContainer,
  fakeEnginePorts,
  fakeId,
  fakeImage,
  fakeNetwork,
  fakeVolume,
  seededEngineState,
} from '@rebroid/engine-adapter/testing';
import { describe, expect, it } from 'vitest';
import type { DockerRebroidIdentityService } from '../containers/services/docker-rebroid-identity.service';
import type { DockerHostsPort } from '../contracts/docker-hosts.port';
import type { DockerEngineService } from '../engine/services/docker-engine.service';
import { rebroidContainerOf } from '../utils/protected-container';
import { DockerOrdinaryResourcesService } from './docker-ordinary-resources.service';

const farHostId = '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10';
const project = { 'com.docker.compose.project': 'rebroid' };
const appImage = 'ghcr.io/maeek/rebroid/app:1';
const deviceImage = 'redroid/redroid:14';
const machine = {
  [resourceLabels.managed]: 'true',
  [resourceLabels.reference]: 'device-1',
};

/** Looks like any other volume, except for its options. */
const folderVolume = (name: string, device: string) => ({
  ...fakeVolume(name),
  Options: { type: 'none', o: 'bind', device },
});

/** An engine with Rebroid, one of its devices and containers of others. */
const open = ({ isKnown = true } = {}) => {
  const state = seededEngineState();
  const app = fakeContainer({
    name: 'app',
    image: appImage,
    labels: project,
    volumes: ['rebroid-data'],
  });
  const device = fakeContainer({
    name: 'device',
    image: deviceImage,
    labels: machine,
    volumes: ['profile'],
  });
  const joined = fakeContainer({ name: 'joined' });
  joined.HostConfig.NetworkMode = `container:${app.Id}`;
  state.containers.push(
    app,
    device,
    joined,
    fakeContainer({ name: 'proxy', image: 'nginx:1', labels: project }),
    // As the command that adds an agent starts it, which labels nothing.
    fakeContainer({
      name: 'rebroid-host-agent',
      image: 'ghcr.io/maeek/rebroid/host-agent:1',
      volumes: ['rebroid-host-agent'],
    }),
  );
  state.images.push(
    fakeImage(appImage),
    fakeImage(deviceImage),
    fakeImage('redroid/redroid:15'),
    fakeImage('redis:8'),
  );
  state.networks.push(
    fakeNetwork('rebroid_default', project),
    fakeNetwork('shared'),
  );
  state.attach(state.network('shared'), app);
  state.volumes.push(
    fakeVolume('rebroid-data'),
    fakeVolume('rebroid_cache', project),
    // Of a device that is gone.
    fakeVolume('orphan', machine),
    fakeVolume('profile'),
    fakeVolume('rebroid-host-agent'),
    fakeVolume('unused'),
    folderVolume('host-etc', '/etc'),
    folderVolume('media', '/srv/media'),
  );
  const settings: Record<string, string> = {
    'app.displaySidecar.containerName': 'rebroid-display',
  };
  const service = new DockerOrdinaryResourcesService(
    {
      localSocketPath: '/run/user/1000/engine/docker.sock',
    } as DockerEngineService,
    {
      read: async () =>
        isKnown
          ? {
              container: rebroidContainerOf(app, app.Config.Hostname),
              displaySidecar: { name: 'rebroid-display' },
            }
          : null,
    } as unknown as DockerRebroidIdentityService,
    {
      get: (key: string) => settings[key],
      getOrThrow: (key: string) => settings[key],
    } as unknown as ConfigService,
    fakeEnginePorts({ hostId: LOCAL_ENGINE_HOST, state }).ports,
    {
      remote: () => ({
        ports: fakeEnginePorts({ hostId: farHostId, state }).ports,
      }),
    } as unknown as DockerHostsPort,
    [{ imagesInUse: async () => ['redroid/redroid:15'] }] as unknown as never,
  );
  return { service, state };
};

const at = (id: string, hostId: string = LOCAL_ENGINE_HOST) => ({
  hostId,
  id,
});
const refusal = { rejection: 'conflict' };
const bind = (source: string, readOnly = false): ContainerMountInput => ({
  type: 'bind',
  source,
  target: '/mnt',
  readOnly,
});
const volume = (source: string): ContainerMountInput => ({
  type: 'volume',
  source,
  target: '/mnt',
  readOnly: false,
});

describe(DockerOrdinaryResourcesService.name, () => {
  it.each([LOCAL_ENGINE_HOST, farHostId])(
    'tells the containers of Rebroid on %s from others',
    async (hostId) => {
      const { service } = open();
      for (const name of ['app', 'proxy', 'device', 'joined'])
        await expect(
          service.container(at(name, hostId)),
          name,
        ).rejects.toMatchObject(refusal);
      await expect(service.container(at('db', hostId))).resolves.toBe(
        fakeId('db'),
      );
      await expect(service.container(at('gone', hostId))).rejects.toMatchObject(
        { rejection: 'not_found' },
      );
    },
  );

  it('lets nothing be changed while Rebroid does not know itself', async () => {
    const { service } = open({ isKnown: false });
    await expect(service.container(at('db'))).rejects.toMatchObject(refusal);
    await expect(service.unusedVolume(at('unused'))).rejects.toMatchObject(
      refusal,
    );
  });

  it.each([LOCAL_ENGINE_HOST, farHostId])(
    'keeps the networks and volumes of Rebroid on %s',
    async (hostId) => {
      const { service } = open();
      const network = at('rebroid_default', hostId);
      await expect(service.network(network)).rejects.toMatchObject(refusal);
      // A container can join it or leave it, but the app still needs it.
      const shared = at('shared', hostId);
      await expect(service.network(shared)).resolves.toBe(
        fakeId('network shared'),
      );
      await expect(service.unusedNetwork(shared)).rejects.toMatchObject(
        refusal,
      );
      await expect(service.unusedNetwork(at('empty', hostId))).resolves.toBe(
        fakeId('network empty'),
      );
      for (const name of [
        'rebroid-data',
        'rebroid_cache',
        'orphan',
        'profile',
        'rebroid-host-agent',
      ])
        await expect(
          service.unusedVolume(at(name, hostId)),
          name,
        ).rejects.toMatchObject(refusal);
      await expect(service.unusedVolume(at('unused', hostId))).resolves.toBe(
        'unused',
      );
    },
  );

  it('keeps the images that Rebroid and its machines start from', async () => {
    const { service } = open();
    for (const name of [appImage, deviceImage, 'redroid/redroid:15'])
      await expect(service.unusedImage(at(name)), name).rejects.toMatchObject(
        refusal,
      );
    await expect(service.unusedImage(at('redis:8'))).resolves.toBe(
      `sha256:${fakeId('redis:8')}`,
    );
  });

  it('keeps the names of its service images from pulls and builds', () => {
    const { service } = open();
    for (const name of [appImage, 'ghcr.io/someone/rebroid/host-agent:1'])
      expect(() => service.assertImageName(name), name).toThrow();
    expect(() => service.assertImageName('redis:8')).not.toThrow();
  });

  it.each([LOCAL_ENGINE_HOST, farHostId])(
    'refuses a new mount on %s that leads to the host or to data of Rebroid',
    async (hostId) => {
      const { service } = open();
      for (const mount of [
        bind('/'),
        bind('/etc', true),
        bind('/var/run/docker.sock'),
        bind('/run/user/1000/engine'),
        volume('rebroid-data'),
        volume('rebroid_cache'),
        volume('orphan'),
        volume('profile'),
        volume('rebroid-host-agent'),
        volume('host-etc'),
      ])
        await expect(
          service.assertMounts(at('db', hostId), [mount]),
          mount.source ?? '',
        ).rejects.toMatchObject(refusal);
      await service.assertMounts(at('db', hostId), [
        bind('/srv/media'),
        volume('unused'),
        volume('media'),
        volume('not-there-yet'),
        { type: 'tmpfs', source: null, target: '/tmp', readOnly: false },
      ] as ContainerMountInput[]);
    },
  );

  it('lets a container keep a mount that it has, but not make it writable', async () => {
    const { service, state } = open();
    const db = state.container('db');
    db.Mounts.push({
      Type: 'bind',
      Source: '/etc/ssl/private',
      Destination: '/mnt',
      RW: false,
    } as (typeof db.Mounts)[number]);
    await service.assertMounts(at('db'), [bind('/etc/ssl/private', true)]);
    await expect(
      service.assertMounts(at('db'), [bind('/etc/ssl/private')]),
    ).rejects.toMatchObject(refusal);
  });
});
