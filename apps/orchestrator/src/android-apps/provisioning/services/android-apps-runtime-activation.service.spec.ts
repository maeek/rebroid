import { describe, it, expect, vi } from 'vitest';
import { AndroidAppsLifecycleTransitionService } from '../../common/services/android-apps-lifecycle-transition.service';
import { AndroidApplication } from '../../android-application.entity';
import { AndroidApplicationLifecycleStage } from '../../contracts/android-application-status';
import { ApplicationProfileMode } from '../../contracts/application-profile-mode';
import { AndroidAppLifecycleJobKind } from '../../persistence/android-app-lifecycle-job.entity';
import { AndroidAppsRuntimeActivationService } from './android-apps-runtime-activation.service';
import { AndroidAppsRuntimeConfigurationService } from './android-apps-runtime-configuration.service';

const reservation = {
  id: 'start-job',
  applicationId: 'app',
  kind: AndroidAppLifecycleJobKind.Start,
};

describe('AndroidAppsRuntimeActivationService', () => {
  const setup = (exists: boolean, failFirstStart = true) => {
    const error = new Error('Network or container not found');
    const startContainer = vi.fn().mockResolvedValue(undefined);
    if (failFirstStart) startContainer.mockRejectedValueOnce(error);
    const createApplicationContainer = vi
      .fn()
      .mockResolvedValue({ id: 'replacement' });
    const createRuntimeBoundary = vi.fn();
    const updateProgress = vi.fn().mockResolvedValue(true);
    const images = {
      imageExists: vi.fn().mockResolvedValue(true),
      pullImage: vi.fn(),
    };
    const readAndroidRendering = vi.fn().mockResolvedValue({
      mode: 'host',
      renderDevice: '/dev/dri/renderD128',
    });
    const config = {
      devices: ['/dev/binder'],
      optionalDevices: ['/dev/ashmem:/dev/ashmem:rwm'],
      cgroupnsMode: 'private',
      containerProfile: 'privileged',
    } as never;
    const lifecycle = {
      startContainer,
      observe: vi.fn().mockResolvedValue({ exists }),
      inspectContainer: vi.fn(),
      removeContainer: vi.fn(),
      stopContainer: vi.fn(),
    };
    const android = {
      shouldPrepareRemoteAccess: vi.fn().mockReturnValue(false),
      prepareRuntime: vi.fn(
        async (_app, _id, beforeRemoteAccess: () => Promise<void>) => {
          await beforeRemoteAccess();
        },
      ),
    };
    const tracker = {
      ensureActive: vi.fn(),
      isCancelled: vi.fn().mockReturnValue(false),
    };
    const network = {
      attachRuntimeSupport: vi.fn(),
      createRuntimeBoundary,
      deviceFixedIp: vi.fn().mockResolvedValue(null),
      startWithPolicy: vi.fn(
        (_app: AndroidApplication, start: () => Promise<void>) => start(),
      ),
    };
    const keyboardLayout = { prepare: vi.fn() };
    const service = new AndroidAppsRuntimeActivationService(
      config,
      lifecycle as never,
      { createApplicationContainer } as never,
      images as never,
      { engineSummary: vi.fn().mockResolvedValue({}) } as never,
      android as never,
      network as never,
      {
        updateProgress,
        advanceJob: AndroidAppsLifecycleTransitionService.prototype.advanceJob,
      } as never,
      tracker as never,
      { append: vi.fn() } as never,
      new AndroidAppsRuntimeConfigurationService(
        config,
        {
          readAndroidRendering,
          readAndroidContainerSecurity: vi.fn().mockResolvedValue({
            profile: 'privileged',
            cgroupnsMode: 'private',
          }),
        } as never,
        lifecycle as never,
        { remove: vi.fn() } as never,
        { hostLoopDevices: async () => null } as never,
      ),
      keyboardLayout as never,
      lifecycle as never,
    );
    const app: AndroidApplication = Object.assign(new AndroidApplication(), {
      id: 'app',
      containerId: 'old',
      networkName: 'app-network',
      volumeName: 'saved-profile',
      profileMode: ApplicationProfileMode.Persistent,
    });
    return {
      app,
      service,
      android,
      network,
      images,
      tracker,
      error,
      startContainer,
      createApplicationContainer,
      createRuntimeBoundary,
      updateProgress,
      lifecycle,
      readAndroidRendering,
      keyboardLayout,
    };
  };

  function deferred<T = void>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    return { promise, resolve, reject };
  }

  async function flush() {
    for (let turn = 0; turn < 30; turn += 1) await Promise.resolve();
  }

  it.each([
    [AndroidApplicationLifecycleStage.ImagePulling, 'existing'],
    [AndroidApplicationLifecycleStage.ContainerStarting, 'existing'],
    [AndroidApplicationLifecycleStage.VolumeCreating, 'new'],
    [AndroidApplicationLifecycleStage.ContainerCreating, 'new'],
  ])(
    'stops before runtime work when %s loses the reservation',
    async (stage, container) => {
      const {
        app,
        service,
        images,
        network,
        startContainer,
        createApplicationContainer,
        updateProgress,
        lifecycle,
      } = setup(true, false);
      if (container === 'new') app.containerId = null;
      images.imageExists.mockResolvedValue(
        stage !== AndroidApplicationLifecycleStage.ImagePulling,
      );
      updateProgress.mockImplementation(
        async (_reservation, patch) => patch.lifecycleStage !== stage,
      );
      await expect(service.activate(app, reservation, 'start')).rejects.toThrow(
        'no longer reserved',
      );
      expect(images.pullImage).not.toHaveBeenCalled();
      if (stage !== AndroidApplicationLifecycleStage.ContainerCreating)
        expect(network.createRuntimeBoundary).not.toHaveBeenCalled();
      expect(network.attachRuntimeSupport).not.toHaveBeenCalled();
      expect(createApplicationContainer).not.toHaveBeenCalled();
      expect(startContainer).not.toHaveBeenCalled();
      expect(lifecycle.observe).not.toHaveBeenCalled();
    },
  );

  it('stops after attachment if the reservation is lost before starting the container', async () => {
    const { app, service, updateProgress, network, startContainer } = setup(
      true,
      false,
    );
    updateProgress.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await expect(service.activate(app, reservation, 'start')).rejects.toThrow(
      'no longer reserved',
    );
    expect(network.attachRuntimeSupport).toHaveBeenCalledTimes(1);
    expect(network.startWithPolicy).not.toHaveBeenCalled();
    expect(startContainer).not.toHaveBeenCalled();
  });

  it('admits Android preparation only after guarded startup', async () => {
    const {
      app,
      service,
      android,
      network,
      updateProgress,
      keyboardLayout,
      startContainer,
    } = setup(true, false);
    const policy = deferred();
    android.shouldPrepareRemoteAccess.mockReturnValue(true);
    network.startWithPolicy.mockImplementation(async (_app, start) => {
      await start();
      await policy.promise;
    });
    const activation = service.activate(app, reservation, 'start');
    await flush();
    expect(android.prepareRuntime).not.toHaveBeenCalled();
    policy.resolve();
    await activation;
    expect(keyboardLayout.prepare).toHaveBeenCalledWith('old');
    expect(keyboardLayout.prepare.mock.invocationCallOrder[0]).toBeLessThan(
      startContainer.mock.invocationCallOrder[0]!,
    );
    expect(android.prepareRuntime).toHaveBeenCalledWith(
      app,
      reservation.id,
      expect.any(Function),
    );
    expect(updateProgress).toHaveBeenCalledWith(
      reservation,
      expect.objectContaining({
        statusMessage: 'Preparing Android remote access.',
      }),
    );
  });

  it('stops Android that failed to become ready or guarded', async () => {
    const { app, service, android, lifecycle, tracker } = setup(true, false);
    android.shouldPrepareRemoteAccess.mockReturnValue(true);
    android.prepareRuntime.mockRejectedValue(new Error('guard failed'));
    await expect(service.activate(app, reservation, 'start')).rejects.toThrow(
      'guard failed',
    );
    expect(lifecycle.stopContainer).toHaveBeenCalledWith('old', 10);

    lifecycle.stopContainer.mockClear();
    tracker.isCancelled.mockReturnValue(true);
    await expect(service.activate(app, reservation, 'start')).rejects.toThrow(
      'guard failed',
    );
    expect(lifecycle.stopContainer).not.toHaveBeenCalled();
  });

  it('does not admit boot or attachment after the reservation is superseded', async () => {
    const { app, service, android, updateProgress } = setup(true, false);
    android.shouldPrepareRemoteAccess.mockReturnValue(true);
    updateProgress.mockImplementation(
      async (_reservation, patch) => patch.lifecycleStage !== 'android_booting',
    );
    await expect(service.activate(app, reservation, 'start')).rejects.toThrow(
      'no longer reserved',
    );
    expect(android.prepareRuntime).not.toHaveBeenCalled();
  });

  it('applies the saved render device and replaces legacy GPU arguments on creation', async () => {
    const { app, service, createApplicationContainer, updateProgress } = setup(
      true,
      false,
    );
    Object.assign(app, {
      containerId: null,
      containerImage: 'redroid/redroid:16.0.0-latest',
      runtimeKind: 'redroid',
      containerArgs:
        'androidboot.redroid_gpu_mode=guest ro.boot.redroid_gpu_node=/dev/dri/renderD129 ro.boot.redroid_gpu_mode=guest ro.secure=0',
    });
    await service.activate(app, reservation, 'provision');

    expect(createApplicationContainer).toHaveBeenCalledWith(
      expect.objectContaining({
        containerArgs: [
          'androidboot.redroid_gpu_mode=host',
          'androidboot.redroid_gpu_node=/dev/dri/renderD128',
          'ro.secure=0',
        ],
        devices: ['/dev/binder', '/dev/dri/renderD128:/dev/dri/renderD128:rwm'],
        optionalDevices: ['/dev/ashmem:/dev/ashmem:rwm'],
      }),
    );
    expect(updateProgress).toHaveBeenCalledWith(
      reservation,
      expect.objectContaining({
        containerId: 'replacement',
        appliedRendering: {
          containerId: 'replacement',
          mode: 'host',
          renderDevice: '/dev/dri/renderD128',
        },
      }),
      expect.objectContaining({ containerArgs: app.containerArgs }),
    );
  });

  it('replaces a stopped host GPU runtime when returning to software and keeps its profile', async () => {
    const {
      app,
      service,
      lifecycle,
      readAndroidRendering,
      createApplicationContainer,
    } = setup(true, false);
    Object.assign(app, {
      containerImage: 'redroid/redroid:16.0.0-latest',
      runtimeKind: 'redroid',
      containerArgs: 'androidboot.redroid_gpu_mode=guest ro.secure=0',
    });
    readAndroidRendering.mockResolvedValue({
      mode: 'software',
      renderDevice: '/dev/dri/renderD128',
    });
    lifecycle.inspectContainer.mockResolvedValue({
      Config: {
        Cmd: [
          'androidboot.redroid_gpu_mode=host',
          'androidboot.redroid_gpu_node=/dev/dri/renderD128',
        ],
      },
      HostConfig: {
        CgroupnsMode: 'private',
        Devices: [
          {
            PathOnHost: '/dev/dri/renderD128',
            PathInContainer: '/dev/dri/renderD128',
            CgroupPermissions: 'rwm',
          },
        ],
      },
      State: { Running: false },
    });
    await service.activate(app, reservation, 'start');

    expect(lifecycle.removeContainer).toHaveBeenCalledWith('old', {
      applicationId: 'app',
      force: false,
      removeVolumes: false,
    });
    expect(createApplicationContainer).toHaveBeenCalledWith(
      expect.objectContaining({
        volumeName: 'saved-profile',
        persistentData: true,
        containerArgs: ['androidboot.redroid_gpu_mode=guest', 'ro.secure=0'],
        devices: ['/dev/binder'],
      }),
    );
    expect(app.appliedRendering).toEqual({
      containerId: 'replacement',
      mode: 'software',
      renderDevice: null,
    });
  });

  it('reuses a matching runtime when optional ashmem was mapped', async () => {
    const { app, service, lifecycle, createApplicationContainer } = setup(
      true,
      false,
    );
    Object.assign(app, { runtimeKind: 'redroid', containerArgs: null });
    lifecycle.inspectContainer.mockResolvedValue({
      Config: {
        Cmd: [
          'androidboot.redroid_gpu_mode=host',
          'androidboot.redroid_gpu_node=/dev/dri/renderD128',
        ],
      },
      HostConfig: {
        Privileged: true,
        CgroupnsMode: 'private',
        Devices: ['/dev/binder', '/dev/ashmem', '/dev/dri/renderD128'].map(
          (path) => ({
            PathOnHost: path,
            PathInContainer: path,
            CgroupPermissions: 'rwm',
          }),
        ),
      },
      State: { Running: false },
    });
    await service.activate(app, reservation, 'start');
    expect(createApplicationContainer).not.toHaveBeenCalled();
    expect(lifecycle.startContainer).toHaveBeenCalledWith('old');
  });

  it('does not apply the platform GPU policy to a generic runtime', async () => {
    const { app, service, readAndroidRendering, createApplicationContainer } =
      setup(true, false);
    Object.assign(app, {
      containerId: null,
      runtimeKind: 'generic',
      containerArgs: 'sleep infinity',
    });
    await service.activate(app, reservation, 'provision');
    expect(readAndroidRendering).not.toHaveBeenCalled();
    expect(createApplicationContainer).toHaveBeenCalledWith(
      expect.objectContaining({
        containerArgs: 'sleep infinity',
        devices: ['/dev/binder'],
      }),
    );
  });

  it('reports a required GPU mapping error returned during Start', async () => {
    const { app, service, lifecycle } = setup(true, false);
    Object.assign(app, { containerId: null, runtimeKind: 'redroid' });
    lifecycle.startContainer.mockRejectedValueOnce(
      new Error('stat /dev/dri/renderD128: no such file'),
    );
    await expect(
      service.activate(app, reservation, 'provision'),
    ).rejects.toThrow(
      'Docker could not map GPU render device /dev/dri/renderD128',
    );
  });

  it('uses one saved setting for comparison and replacement even if the setting changes', async () => {
    const {
      app,
      service,
      lifecycle,
      readAndroidRendering,
      createApplicationContainer,
    } = setup(true, false);
    app.runtimeKind = 'redroid';
    lifecycle.inspectContainer.mockImplementation(async () => {
      readAndroidRendering.mockResolvedValue({
        mode: 'software',
        renderDevice: null,
      });
      return {
        Config: { Cmd: ['androidboot.redroid_gpu_mode=guest'] },
        HostConfig: { CgroupnsMode: 'private', Devices: [] },
        State: { Running: false },
      };
    });
    await service.activate(app, reservation, 'start');
    expect(createApplicationContainer).toHaveBeenCalledWith(
      expect.objectContaining({
        devices: ['/dev/binder', '/dev/dri/renderD128:/dev/dri/renderD128:rwm'],
      }),
    );
    expect(app.appliedRendering).toEqual({
      containerId: 'replacement',
      mode: 'host',
      renderDevice: '/dev/dri/renderD128',
    });
  });

  it('starts a replacement with the same persistent profile if the old container disappears', async () => {
    const {
      app,
      service,
      startContainer,
      createApplicationContainer,
      createRuntimeBoundary,
      updateProgress,
    } = setup(false);
    await service.activate(app, reservation, 'start');

    expect(updateProgress).toHaveBeenCalledWith(
      reservation,
      expect.objectContaining({ containerId: null }),
    );
    expect(createRuntimeBoundary).toHaveBeenCalledTimes(1);
    expect(createApplicationContainer).toHaveBeenCalledWith(
      expect.objectContaining({
        volumeName: 'saved-profile',
        persistentData: true,
      }),
    );
    expect(startContainer.mock.calls).toEqual([['old'], ['replacement']]);
    expect(app.containerId).toBe('replacement');
  });

  it('preserves the start failure if the app container still exists', async () => {
    const { app, service, error, createApplicationContainer } = setup(true);
    await expect(service.activate(app, reservation, 'start')).rejects.toBe(
      error,
    );
    expect(createApplicationContainer).not.toHaveBeenCalled();
  });

  it('creates a routed container at its fixed IP without IPv6 and records the IP with the container', async () => {
    const {
      app,
      service,
      network,
      createApplicationContainer,
      updateProgress,
    } = setup(true, false);
    app.containerId = null;
    app.egressGatewayId = 'gateway-nl';
    app.networkIp = '10.9.0.2';
    network.deviceFixedIp.mockResolvedValue('10.1.0.2');

    await service.activate(app, reservation, 'start');

    expect(createApplicationContainer).toHaveBeenCalledWith(
      expect.objectContaining({ networkIpv4: '10.1.0.2', disableIpv6: true }),
    );
    expect(updateProgress).toHaveBeenCalledWith(
      reservation,
      expect.objectContaining({
        containerId: 'replacement',
        networkIp: '10.1.0.2',
      }),
      expect.anything(),
    );
    expect(network.startWithPolicy).toHaveBeenCalledWith(
      expect.objectContaining({ networkIp: '10.1.0.2' }),
      expect.any(Function),
      expect.anything(),
    );
  });

  it('keeps IPv6 for a direct device and clears the IP on a legacy network', async () => {
    const { app, service, createApplicationContainer, updateProgress } = setup(
      true,
      false,
    );
    app.containerId = null;
    app.egressGatewayId = null;
    app.networkIp = '10.9.0.2';

    await service.activate(app, reservation, 'start');

    expect(createApplicationContainer).toHaveBeenCalledWith(
      expect.objectContaining({ networkIpv4: null, disableIpv6: false }),
    );
    expect(updateProgress).toHaveBeenCalledWith(
      reservation,
      expect.objectContaining({ networkIp: null }),
      expect.anything(),
    );
  });

  it('creates a routed container with IPv6 on when the host kernel has no IPv6', async () => {
    const { app, service, createApplicationContainer } = setup(true, false);
    app.containerId = null;
    app.egressGatewayId = 'gateway-nl';
    createApplicationContainer.mockRejectedValueOnce(
      new Error(
        'open /proc/sys/net/ipv6/conf/all/disable_ipv6: no such file or directory',
      ),
    );

    await service.activate(app, reservation, 'start');

    expect(createApplicationContainer).toHaveBeenLastCalledWith(
      expect.objectContaining({ disableIpv6: false }),
    );
  });
});
