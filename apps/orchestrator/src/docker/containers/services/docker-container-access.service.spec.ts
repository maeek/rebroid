import { describe, it, expect } from 'vitest';
import { fakeContainer } from '@rebroid/engine-adapter/testing';
import type Dockerode from 'dockerode';
import type { RebroidIdentity } from '../../utils/protected-container';
import { DockerContainerAccessService } from './docker-container-access.service';

const own = {
  container: {
    id: 'own',
    hostname: 'rebroid',
    composeProject: 'deploy',
    volumes: ['rebroid-data'],
    sources: [],
  },
  displaySidecar: { name: 'rebroid-display-sidecar' },
} satisfies RebroidIdentity;

const world = (
  fields: Partial<Parameters<typeof fakeContainer>[0]>,
  hostConfig: object = {},
  identity: RebroidIdentity | null = own,
) => {
  const containers = [
    fakeContainer({ name: 'web', ...fields }),
    fakeContainer({
      name: 'firewall',
      labels: { 'com.docker.compose.project': 'deploy' },
    }),
  ];
  Object.assign(containers[0].HostConfig, hostConfig);
  const missing = new Error('gone');
  const service = new DockerContainerAccessService(
    {
      localSocketPath: '/var/run/docker.sock',
      isDockerNotFound: (error: unknown) => error === missing,
    } as never,
    {
      inspectContainer: async (
        reference: string,
      ): Promise<Dockerode.ContainerInspectInfo> => {
        const found = containers.find(
          ({ Id, Name }) => Id === reference || Name === `/${reference}`,
        );
        if (!found) throw missing;
        return found;
      },
    } as never,
    { read: async () => identity } as never,
  );
  return { service, containers };
};

const accessOf = (...options: Parameters<typeof world>) =>
  world(...options).service.read('web');

const device = {
  'com.rebroid.managed': 'true',
  'com.rebroid.application-id': 'app-1',
  'com.rebroid.component': 'runtime',
};

describe('DockerContainerAccessService', () => {
  it('opens an ordinary container', async () => {
    await expect(accessOf({})).resolves.toEqual({
      ownService: false,
      hostAccess: null,
    });
  });

  it.each([
    ['its Compose project', { 'com.docker.compose.project': 'deploy' }, {}],
    ['a namespace it shares', {}, { NetworkMode: 'container:firewall' }],
    ['a namespace of one that is gone', {}, { PidMode: 'container:gone' }],
  ])('knows one of its own by %s', async (_case, labels, hostConfig) => {
    await expect(accessOf({ labels }, hostConfig)).resolves.toMatchObject({
      ownService: true,
    });
  });

  it('takes the container of a machine for no service', async () => {
    await expect(accessOf({ labels: device })).resolves.toMatchObject({
      ownService: false,
    });
  });

  describe('in the list', () => {
    const listed = async (
      fields: Parameters<typeof world>[0],
      hostConfig: object = {},
      identity: RebroidIdentity | null = own,
      networks = ['bridge'],
    ) => {
      const { service, containers } = world(fields, hostConfig, identity);
      const rows = containers.map(({ Id, Name, Config }) => ({
        id: Id,
        names: [Name.slice(1)],
        labels: Config.Labels,
        image: Config.Image,
        networks,
      }));
      return (await service.markOwnServices(rows))
        .filter(({ ownService }) => ownService)
        .map(({ names }) => names[0]);
    };

    it('finds its own services and no others', async () => {
      await expect(listed({})).resolves.toEqual(['firewall']);
      await expect(listed({ labels: device })).resolves.toEqual(['firewall']);
    });

    it('looks into a container that has no network of its own', async () => {
      const joined = { NetworkMode: 'container:firewall' };
      await expect(listed({}, joined, own, [])).resolves.toEqual([
        'web',
        'firewall',
      ]);
      await expect(listed({}, {}, own, [])).resolves.toEqual(['firewall']);
    });

    it('counts every container but a machine’s while it does not know itself', async () => {
      await expect(listed({}, {}, null)).resolves.toEqual(['web', 'firewall']);
      await expect(listed({ labels: device }, {}, null)).resolves.toEqual([
        'firewall',
      ]);
    });
  });

  it('names the way to the host', async () => {
    await expect(accessOf({}, { Privileged: true })).resolves.toEqual({
      ownService: false,
      hostAccess: 'privileged',
    });
    await expect(accessOf({ volumes: ['rebroid-data'] })).resolves.toEqual({
      ownService: false,
      hostAccess: 'rebroid-data',
    });
  });

  it('does not guess while Rebroid does not know itself', async () => {
    await expect(accessOf({}, {}, null)).resolves.toBeNull();
  });
});
