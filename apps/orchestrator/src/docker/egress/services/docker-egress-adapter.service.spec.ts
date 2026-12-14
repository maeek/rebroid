import { ContainerCommandFailedException } from '../../docker.types';
import { DockerErrorClassifier } from '../../engine/services/docker-error-classifier.service';
import { DockerEgressAdapterService } from './docker-egress-adapter.service';

const gatewayId = '7d0c1e2f-3a4b-4c5d-8e9f-0a1b2c3d4e5f';
const adapterName = 'rebroid-egress-adapter-7d0c1e2f3a4b';
const image = 'ghcr.io/maeek/rebroid/egress-adapter:latest';

const adapterLabels = (id = gatewayId) => ({
  'com.rebroid.managed': 'true',
  'com.rebroid.component': 'egress-adapter',
  'com.rebroid.egress-gateway-id': id,
  'com.rebroid.resource-prefix': 'rebroid',
});

const notFound = Object.assign(new Error('No such container'), {
  statusCode: 404,
});

const setup = () => {
  const errors = new DockerErrorClassifier();
  const containers = new Map<string, Record<string, jest.Mock>>();
  const docker = {
    createContainer: jest.fn(),
    getContainer: jest.fn(
      (id: string) =>
        containers.get(id) ?? {
          inspect: jest.fn().mockRejectedValue(notFound),
          remove: jest.fn().mockRejectedValue(notFound),
        },
    ),
  };
  const engine = {
    docker,
    resourcePrefix: 'rebroid',
    read: jest.fn((operation: () => Promise<unknown>) => operation()),
    mutate: jest.fn((operation: () => Promise<unknown>) => operation()),
    isDockerNotFound: (error: unknown) => errors.isDockerNotFound(error),
    errorMessage: (error: unknown) => errors.errorMessage(error),
  };
  const config = {
    getOrThrow: jest.fn(
      (key: string) =>
        ({
          'app.egressAdapter.image': image,
        })[key],
    ),
  };
  const images = {
    imageExists: jest.fn().mockResolvedValue(true),
    inspectImage: jest.fn().mockResolvedValue({
      Config: { Labels: { 'com.rebroid.egress-adapter.version': '2' } },
    }),
    pullImage: jest.fn().mockResolvedValue(undefined),
  };
  const exec = { execInContainerWithOutput: jest.fn() };
  const service = new DockerEgressAdapterService(
    engine as never,
    config as never,
    images as never,
    exec as never,
  );
  return { service, docker, containers, images, exec };
};

const request = {
  gatewayId,
  vpnContainerId: 'vpn-id',
  egressMac: '02:42:ac:1e:00:02',
  egressSubnet: '172.30.0.0/16',
  egressHostIp: '172.30.0.1',
  dockerMacs: ['02:42:ac:11:00:05', '02:42:ac:1e:00:02'],
};

describe('DockerEgressAdapterService', () => {
  it('names the adapter after the gateway', () => {
    expect(setup().service.adapterContainerName(gatewayId)).toBe(adapterName);
  });

  it("runs the adapter in the VPN container's network namespace with only network capabilities", async () => {
    const { service, docker, images } = setup();
    const start = jest.fn();
    docker.createContainer.mockResolvedValue({ id: 'adapter-id', start });

    await expect(service.runAdapter(request)).resolves.toEqual({
      containerId: 'adapter-id',
    });
    expect(images.pullImage).not.toHaveBeenCalled();
    expect(docker.createContainer).toHaveBeenCalledWith({
      Image: image,
      name: adapterName,
      Env: [
        'EGRESS_MAC=02:42:ac:1e:00:02',
        'EGRESS_SUBNET=172.30.0.0/16',
        'EGRESS_HOST_IP=172.30.0.1',
        'DOCKER_MACS=02:42:ac:11:00:05,02:42:ac:1e:00:02',
        'CHECK_INTERVAL_SECONDS=5',
      ],
      Labels: adapterLabels(),
      HostConfig: {
        NetworkMode: 'container:vpn-id',
        CapDrop: ['ALL'],
        CapAdd: ['NET_ADMIN', 'NET_RAW'],
        SecurityOpt: ['no-new-privileges:true'],
        ReadonlyRootfs: true,
        Tmpfs: {
          '/run': 'rw,noexec,nosuid,nodev,size=1m',
          '/run/egress-adapter': 'rw,noexec,nosuid,nodev,size=1m',
          '/tmp': 'rw,noexec,nosuid,nodev,size=8m',
        },
        RestartPolicy: { Name: 'no' },
        AutoRemove: false,
        Memory: 64 * 1024 * 1024,
        PidsLimit: 64,
      },
    });
    const [options] = docker.createContainer.mock.calls[0] as [
      { HostConfig: Record<string, unknown> },
    ];
    expect(options.HostConfig).not.toHaveProperty('Mounts');
    expect(options.HostConfig).not.toHaveProperty('Binds');
    expect(options.HostConfig).not.toHaveProperty('Privileged');
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("replaces the gateway's previous adapter", async () => {
    const { service, docker, containers } = setup();
    const remove = jest.fn();
    containers.set(adapterName, {
      inspect: jest.fn().mockResolvedValue({
        Id: 'old-adapter',
        Config: { Labels: adapterLabels() },
      }),
      remove,
    });
    const start = jest.fn();
    docker.createContainer.mockResolvedValue({ id: 'adapter-id', start });

    await service.runAdapter(request);
    expect(remove).toHaveBeenCalledWith({ force: true });
    expect(remove.mock.invocationCallOrder[0]).toBeLessThan(
      docker.createContainer.mock.invocationCallOrder[0],
    );
  });

  it('removes an adapter that fails to start', async () => {
    const { service, docker } = setup();
    const remove = jest.fn();
    docker.createContainer.mockResolvedValue({
      id: 'adapter-id',
      start: jest.fn().mockRejectedValue(new Error('cannot join namespace')),
      remove,
    });
    await expect(service.runAdapter(request)).rejects.toThrow(
      'cannot join namespace',
    );
    expect(remove).toHaveBeenCalledWith({ force: true });
  });

  it('never removes a container of the same name it does not own', async () => {
    const { service, containers } = setup();
    const remove = jest.fn();
    containers.set(adapterName, {
      inspect: jest.fn().mockResolvedValue({
        Id: 'foreign',
        Config: { Labels: adapterLabels('another-gateway') },
      }),
      remove,
    });
    await expect(service.removeAdapter(gatewayId)).rejects.toThrow(
      'not managed',
    );
    expect(remove).not.toHaveBeenCalled();
    containers.delete(adapterName);
    await expect(service.removeAdapter(gatewayId)).resolves.toBeUndefined();
  });

  describe('ensureImage', () => {
    const missingUntilPulled = (
      images: ReturnType<typeof setup>['images'],
      pulledVersion = '2',
    ) => {
      let present = false;
      images.imageExists.mockImplementation(() => Promise.resolve(present));
      images.inspectImage.mockImplementation(() =>
        Promise.resolve({
          Config: {
            Labels: { 'com.rebroid.egress-adapter.version': pulledVersion },
          },
        }),
      );
      images.pullImage.mockImplementation(() => {
        present = true;
        return Promise.resolve();
      });
    };

    it('uses the local image when it is the expected adapter version', async () => {
      const { service, images } = setup();
      await service.ensureImage();
      expect(images.pullImage).not.toHaveBeenCalled();
    });

    it('pulls the published image once when it is missing, without managing it', async () => {
      const { service, images } = setup();
      missingUntilPulled(images);

      await Promise.all([service.ensureImage(), service.ensureImage()]);
      await service.ensureImage();

      expect(images.pullImage).toHaveBeenCalledTimes(1);
      expect(images.pullImage).toHaveBeenCalledWith(
        image,
        undefined,
        undefined,
        expect.objectContaining({ managed: false }),
      );
    });

    it('pulls again over an image from an older adapter version', async () => {
      const { service, images } = setup();
      images.inspectImage
        .mockResolvedValueOnce({
          Config: { Labels: { 'com.rebroid.egress-adapter.version': '1' } },
        })
        .mockResolvedValue({
          Config: { Labels: { 'com.rebroid.egress-adapter.version': '2' } },
        });
      await service.ensureImage();
      expect(images.pullImage).toHaveBeenCalledTimes(1);
    });

    it('refuses a pulled image of another adapter version', async () => {
      const { service, images } = setup();
      missingUntilPulled(images, '3');
      await expect(service.ensureImage()).rejects.toThrow(
        `The egress adapter image ${image} is adapter version 3, but this Rebroid needs version 2. Set EGRESS_ADAPTER_IMAGE to a matching image.`,
      );
    });

    it('says how to supply the image when the pull fails', async () => {
      const { service, images } = setup();
      images.imageExists.mockResolvedValue(false);
      images.pullImage.mockRejectedValueOnce(new Error('registry unreachable'));
      await expect(service.ensureImage()).rejects.toThrow(
        `Could not pull the egress adapter image ${image}: registry unreachable. Load it on the host or set EGRESS_ADAPTER_IMAGE.`,
      );
    });

    it('keeps pulling for other callers when the first caller gives up', async () => {
      const { service, images } = setup();
      missingUntilPulled(images);
      let finishPull!: () => void;
      images.pullImage.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finishPull = () => {
              images.imageExists.mockResolvedValue(true);
              resolve();
            };
          }),
      );
      const first = new AbortController();

      const abandoned = service.ensureImage(first.signal);
      const waiting = service.ensureImage();
      await new Promise((resolve) => setImmediate(resolve));
      first.abort(new Error('run canceled'));

      await expect(abandoned).rejects.toThrow('run canceled');
      finishPull();
      await expect(waiting).resolves.toBeUndefined();
      expect(images.pullImage).toHaveBeenCalledTimes(1);
    });

    it('tries again after a failed pull', async () => {
      const { service, images } = setup();
      missingUntilPulled(images);
      images.pullImage.mockRejectedValueOnce(new Error('pull failed'));
      await expect(service.ensureImage()).rejects.toThrow('pull failed');
      await service.ensureImage();
      expect(images.pullImage).toHaveBeenCalledTimes(2);
    });
  });

  describe('readHealth', () => {
    const running = (health?: string) => ({
      Id: 'adapter-id',
      Config: { Labels: adapterLabels() },
      HostConfig: { NetworkMode: 'container:vpn-id' },
      State: {
        Running: true,
        Status: 'running',
        ...(health ? { Health: { Status: health } } : {}),
      },
    });

    it('reports a missing adapter', async () => {
      await expect(setup().service.readHealth(gatewayId)).resolves.toEqual({
        containerId: null,
        state: 'missing',
        health: null,
        status: null,
        vpnContainerId: null,
        exit: null,
      });
    });

    it('combines the HEALTHCHECK verdict with the status file', async () => {
      const { service, containers, exec } = setup();
      containers.set(adapterName, {
        inspect: jest.fn().mockResolvedValue(running('healthy')),
      });
      const status = {
        rules: true,
        route: 'tunnel',
        replyRoute: true,
        forwarding: true,
        checkedAt: '2026-12-13T10:00:00.000Z',
      };
      exec.execInContainerWithOutput.mockResolvedValue({
        stdout: JSON.stringify(status),
        stderr: '',
        exitCode: 0,
      });

      await expect(service.readHealth(gatewayId)).resolves.toEqual({
        containerId: 'adapter-id',
        state: 'running',
        health: 'healthy',
        status,
        vpnContainerId: 'vpn-id',
        exit: null,
      });
      expect(exec.execInContainerWithOutput).toHaveBeenCalledWith(
        'adapter-id',
        ['cat', '/run/egress-adapter/status.json'],
        expect.objectContaining({ timeoutMs: expect.any(Number) }),
      );
    });

    it.each([
      ['malformed', { stdout: '{"rules":"yes"}', stderr: '', exitCode: 0 }],
      ['not JSON', { stdout: 'starting', stderr: '', exitCode: 0 }],
    ])('ignores a %s status file', async (_case, output) => {
      const { service, containers, exec } = setup();
      containers.set(adapterName, {
        inspect: jest.fn().mockResolvedValue(running('starting')),
      });
      exec.execInContainerWithOutput.mockResolvedValue(output);
      await expect(service.readHealth(gatewayId)).resolves.toMatchObject({
        state: 'running',
        health: 'starting',
        status: null,
      });
    });

    it('reads the status from the latest health check without running a command', async () => {
      const { service, containers, exec } = setup();
      const status = (checkedAt: string) => ({
        rules: true,
        route: 'tunnel',
        replyRoute: true,
        forwarding: true,
        checkedAt,
      });
      const latest = status(new Date(Date.now() - 3_000).toISOString());
      const inspect = running('healthy');
      containers.set(adapterName, {
        inspect: jest.fn().mockResolvedValue({
          ...inspect,
          State: {
            ...inspect.State,
            Health: {
              Status: 'healthy',
              Log: [
                {
                  End: new Date(Date.now() - 8_000).toISOString(),
                  ExitCode: 0,
                  Output: `${JSON.stringify(status('2026-12-13T09:00:00Z'))}\n`,
                },
                {
                  End: new Date(Date.now() - 2_000).toISOString(),
                  ExitCode: 1,
                  Output: `${JSON.stringify(latest)}\negress-adapter: the status is 40s old\n`,
                },
              ],
            },
          },
        }),
      });

      await expect(service.readHealth(gatewayId)).resolves.toMatchObject({
        health: 'healthy',
        status: latest,
      });
      expect(exec.execInContainerWithOutput).not.toHaveBeenCalled();
    });

    it('reads the status file when health checks have stopped running', async () => {
      const { service, containers, exec } = setup();
      const inspect = running('healthy');
      containers.set(adapterName, {
        inspect: jest.fn().mockResolvedValue({
          ...inspect,
          State: {
            ...inspect.State,
            Health: {
              Status: 'healthy',
              Log: [
                {
                  End: new Date(Date.now() - 120_000).toISOString(),
                  ExitCode: 0,
                  Output:
                    '{"rules":true,"route":"tunnel","replyRoute":true,"forwarding":true,"checkedAt":"2026-12-13T09:00:00Z"}',
                },
              ],
            },
          },
        }),
      });
      exec.execInContainerWithOutput.mockResolvedValue({
        stdout: 'not json',
        stderr: '',
        exitCode: 0,
      });

      await expect(service.readHealth(gatewayId)).resolves.toMatchObject({
        status: null,
      });
      expect(exec.execInContainerWithOutput).toHaveBeenCalledTimes(1);
    });

    it('reports a stopped adapter with its exit code and last output, without reading its status', async () => {
      const { service, containers, exec } = setup();
      const frame = (stream: number, text: string) => {
        const header = Buffer.alloc(8);
        header[0] = stream;
        header.writeUInt32BE(Buffer.byteLength(text), 4);
        return Buffer.concat([header, Buffer.from(text)]);
      };
      const logs = jest
        .fn()
        .mockResolvedValue(
          Buffer.concat([
            frame(1, 'egress-adapter: an older adapter started\n'),
            frame(
              2,
              '{"level":50,"time":1,"service":"egress-adapter","msg":"no interface has MAC 02:42:ac:1e:00:02"}\n',
            ),
          ]),
        );
      containers.set(adapterName, {
        inspect: jest.fn().mockResolvedValue({
          ...running(),
          State: { Running: false, Status: 'exited', ExitCode: 2 },
        }),
      });
      containers.set('adapter-id', { logs });

      await expect(service.readHealth(gatewayId)).resolves.toMatchObject({
        state: 'stopped',
        health: null,
        status: null,
        exit: {
          code: 2,
          output:
            'egress-adapter: an older adapter started no interface has MAC 02:42:ac:1e:00:02',
        },
      });
      expect(logs).toHaveBeenCalledWith(
        expect.objectContaining({ stdout: true, stderr: true, tail: 20 }),
      );
      expect(exec.execInContainerWithOutput).not.toHaveBeenCalled();
    });

    it("lists the gateway ids of this stack's adapters", async () => {
      const { service, docker } = setup();
      Object.assign(docker, {
        listContainers: jest
          .fn()
          .mockResolvedValue([
            { Labels: adapterLabels('a') },
            { Labels: adapterLabels('b') },
          ]),
      });
      await expect(service.listAdapterGatewayIds()).resolves.toEqual([
        'a',
        'b',
      ]);
    });
  });

  describe('testExitIp', () => {
    const withRunningAdapter = () => {
      const context = setup();
      context.containers.set(adapterName, {
        inspect: jest.fn().mockResolvedValue({
          Id: 'adapter-id',
          Config: { Labels: adapterLabels() },
          State: { Running: true, Status: 'running' },
        }),
      });
      return context;
    };

    it('runs exit-ip in the adapter and returns its answer', async () => {
      const { service, exec } = withRunningAdapter();
      exec.execInContainerWithOutput.mockResolvedValue({
        stdout: '{"ip":"203.0.113.7","country":"NL"}\n',
        stderr: '',
        exitCode: 0,
      });

      await expect(
        service.testExitIp(gatewayId, 'https://ipinfo.io/json'),
      ).resolves.toEqual({ ip: '203.0.113.7', country: 'NL' });
      expect(exec.execInContainerWithOutput).toHaveBeenCalledWith(
        'adapter-id',
        ['egress-adapter', 'exit-ip', 'https://ipinfo.io/json'],
        expect.objectContaining({ timeoutMs: expect.any(Number) }),
      );
    });

    it('accepts an unknown country', async () => {
      const { service, exec } = withRunningAdapter();
      exec.execInContainerWithOutput.mockResolvedValue({
        stdout: '{"ip":"2001:db8::1","country":null}',
        stderr: '',
        exitCode: 0,
      });
      await expect(
        service.testExitIp(gatewayId, 'https://ipinfo.io/json'),
      ).resolves.toEqual({ ip: '2001:db8::1', country: null });
    });

    it.each([
      ['an invalid address', '{"ip":"not-an-ip","country":"NL"}'],
      ['no JSON', 'curl: (6) Could not resolve host'],
    ])('rejects %s', async (_case, stdout) => {
      const { service, exec } = withRunningAdapter();
      exec.execInContainerWithOutput.mockResolvedValue({
        stdout,
        stderr: '',
        exitCode: 0,
      });
      await expect(
        service.testExitIp(gatewayId, 'https://ipinfo.io/json'),
      ).rejects.toThrow('exit IP');
    });

    it('surfaces a failed lookup', async () => {
      const { service, exec } = withRunningAdapter();
      exec.execInContainerWithOutput.mockRejectedValue(
        new ContainerCommandFailedException({
          message: 'exit-ip failed',
          command: ['egress-adapter'],
          exitCode: 1,
          stdout: '',
          stderr: 'timeout',
        }),
      );
      await expect(
        service.testExitIp(gatewayId, 'https://ipinfo.io/json'),
      ).rejects.toThrow('exit-ip failed');
    });

    it('refuses a URL that is not HTTP and an adapter that is not running', async () => {
      const { service, exec } = withRunningAdapter();
      await expect(
        service.testExitIp(gatewayId, 'file:///etc/passwd'),
      ).rejects.toThrow('HTTP');
      await expect(
        setup().service.testExitIp(gatewayId, 'https://ipinfo.io/json'),
      ).rejects.toThrow('not running');
      expect(exec.execInContainerWithOutput).not.toHaveBeenCalled();
    });
  });

  describe('runRouteHelper', () => {
    const frame = (text: string, stream = 1) => {
      const body = Buffer.from(text);
      const header = Buffer.alloc(8);
      header[0] = stream;
      header.writeUInt32BE(body.length, 4);
      return Buffer.concat([header, body]);
    };

    const helper = (statusCode: number, stdout: string, stderr = '') => ({
      id: 'helper-id',
      start: jest.fn().mockResolvedValue(undefined),
      wait: jest.fn().mockResolvedValue({ StatusCode: statusCode }),
      logs: jest.fn(({ stdout: out }: { stdout: boolean }) =>
        Promise.resolve(out ? frame(stdout) : frame(stderr, 2)),
      ),
      remove: jest.fn().mockResolvedValue(undefined),
    });

    it("runs once in the VPN container's namespace with NET_ADMIN only and returns its output", async () => {
      const { service, docker } = setup();
      const container = helper(0, '[{"dst":"128.0.0.0/1"}]\n');
      docker.createContainer.mockResolvedValue(container);

      await expect(
        service.runRouteHelper({
          gatewayId,
          vpnContainerId: 'vpn-id',
          command: 'route-apply',
          env: {
            ROUTE_ADD: '192.0.0.0/2 dev tun0 proto 211',
            ROUTE_FLUSH_PROTO: '211',
          },
        }),
      ).resolves.toBe('[{"dst":"128.0.0.0/1"}]\n');
      expect(docker.createContainer).toHaveBeenCalledWith(
        expect.objectContaining({
          Image: image,
          name: 'rebroid-egress-routes-7d0c1e2f3a4b',
          Cmd: ['route-apply'],
          Env: [
            'ROUTE_ADD=192.0.0.0/2 dev tun0 proto 211',
            'ROUTE_FLUSH_PROTO=211',
          ],
          Healthcheck: { Test: ['NONE'] },
          Labels: expect.objectContaining({
            'com.rebroid.component': 'egress-route-helper',
          }),
          HostConfig: expect.objectContaining({
            NetworkMode: 'container:vpn-id',
            CapDrop: ['ALL'],
            CapAdd: ['NET_ADMIN'],
            SecurityOpt: ['no-new-privileges:true'],
            ReadonlyRootfs: true,
          }),
        }),
      );
      expect(container.remove).toHaveBeenCalledWith({ force: true });
    });

    it('fails with its last error line and still removes it', async () => {
      const { service, docker } = setup();
      const container = helper(
        2,
        '',
        'egress-adapter: could not add route 192.0.0.0/2\n',
      );
      docker.createContainer.mockResolvedValue(container);

      await expect(
        service.runRouteHelper({
          gatewayId,
          vpnContainerId: 'vpn-id',
          command: 'routes',
        }),
      ).rejects.toThrow(
        'The route helper failed: could not add route 192.0.0.0/2.',
      );
      expect(container.remove).toHaveBeenCalled();
    });

    it('counts creating and starting the helper in its timeout and removes one created late', async () => {
      const { service, docker } = setup();
      const container = helper(0, '');
      let created!: (value: unknown) => void;
      docker.createContainer.mockReturnValue(
        new Promise((resolve) => (created = resolve)),
      );

      await expect(
        service.runRouteHelper({
          gatewayId,
          vpnContainerId: 'vpn-id',
          command: 'routes',
          timeoutMs: 10,
        }),
      ).rejects.toThrow('did not finish');
      created(container);
      await new Promise((resolve) => setImmediate(resolve));
      expect(container.start).not.toHaveBeenCalled();
      expect(container.remove).toHaveBeenCalledWith({ force: true });

      const stuck = helper(0, '');
      stuck.start.mockReturnValue(new Promise(() => undefined));
      docker.createContainer.mockResolvedValue(stuck);
      await expect(
        service.runRouteHelper({
          gatewayId,
          vpnContainerId: 'vpn-id',
          command: 'routes',
          timeoutMs: 10,
        }),
      ).rejects.toThrow('did not finish');
      expect(stuck.remove).toHaveBeenCalled();
    });

    it("removes only this stack's own route helpers that are not running now", async () => {
      const { service, docker } = setup();
      const removals: string[] = [];
      const helperLabels = (id: string, prefix = 'rebroid') => ({
        'com.rebroid.managed': 'true',
        'com.rebroid.component': 'egress-route-helper',
        'com.rebroid.egress-gateway-id': id,
        'com.rebroid.resource-prefix': prefix,
      });
      const listContainers = jest.fn().mockResolvedValue([
        { Id: 'left', Labels: helperLabels('crashed') },
        { Id: 'other-stack', Labels: helperLabels('x', 'test') },
        { Id: 'adapter', Labels: adapterLabels('y') },
      ]);
      Object.assign(docker, { listContainers });
      docker.getContainer.mockImplementation((id: string) => ({
        inspect: jest.fn().mockRejectedValue(notFound),
        remove: jest.fn(async () => {
          removals.push(id);
        }),
      }));

      await expect(service.removeStaleRouteHelpers()).resolves.toEqual([
        'crashed',
      ]);
      expect(removals).toEqual(['left']);
      expect(listContainers).toHaveBeenCalledWith(
        expect.objectContaining({
          filters: {
            label: [
              'com.rebroid.managed=true',
              'com.rebroid.component=egress-route-helper',
              'com.rebroid.resource-prefix=rebroid',
            ],
          },
        }),
      );
    });

    it('gives up on a helper that does not finish and removes it', async () => {
      const { service, docker } = setup();
      const container = helper(0, '');
      container.wait.mockReturnValue(new Promise(() => undefined));
      docker.createContainer.mockResolvedValue(container);

      await expect(
        service.runRouteHelper({
          gatewayId,
          vpnContainerId: 'vpn-id',
          command: 'routes',
          timeoutMs: 10,
        }),
      ).rejects.toThrow('did not finish');
      expect(container.remove).toHaveBeenCalled();
    });
  });
});
