import { it, expect, vi } from 'vitest';
import { OperationDeadlineExceededError } from '../../../common/operation-deadline';
import { DockerHealthService } from './docker-health.service';

const assess = (info: unknown) =>
  new DockerHealthService(
    { info: async () => info } as never,
    {} as never,
  ).runtimeSuitabilityHealth();

it('resolves Docker and Podman field aliases while retaining explicit false and original text', async () => {
  const health = await assess({
    DockerRootDir: ' ',
    Store: { GraphRoot: '/podman/storage' },
    MemoryLimit: false,
    Host: { MemoryLimit: true, CgroupVersion: 'v2' },
    host: { cgroupManager: 'systemd' },
    SecurityOptions: [' isolated ', ' ', 1],
  });
  expect(health).toMatchObject({
    ok: false,
    message: expect.stringContaining('memory limits'),
    details: {
      graphRoot: '/podman/storage',
      cgroupVersion: 'v2',
      cgroupManager: 'systemd',
      memoryLimit: false,
      securityOptions: ' isolated ',
    },
  });
});

it.each([
  { Host: { Security: { Rootless: true } } },
  { host: { security: { rootless: true } } },
  { SecurityOptions: ['Name=RootLess'] },
  { store: { graphRoot: '/home/test/.local/share/containers/storage' } },
])('gives rootless engines precedence over other diagnostics', async (info) => {
  const health = await assess({
    ...info,
    OperatingSystem: 'DOCKER DESKTOP',
    MemoryLimit: false,
  });
  expect(health).toMatchObject({
    status: 'unhealthy',
    details: { rootless: true },
    message: expect.stringContaining('rootless'),
  });
});

it('reports Docker Desktop separately and retains unknown properties as null', async () => {
  expect(await assess({ OperatingSystem: 'Docker Desktop' })).toMatchObject({
    status: 'unhealthy',
    message: expect.stringContaining('Docker Desktop'),
  });
  expect(await assess(null)).toMatchObject({
    status: 'healthy',
    details: {
      rootless: false,
      graphRoot: null,
      memoryLimit: null,
      securityOptions: null,
    },
  });
});

it('reports a Docker probe that misses its deadline as busy rather than offline', async () => {
  const health = new DockerHealthService(
    {
      ping: () => Promise.reject(new OperationDeadlineExceededError()),
      readForPage: (read: () => Promise<unknown>) => read(),
      errorMessage: () => 'unreachable',
    } as never,
    {} as never,
  );
  await expect(health.dockerHealth()).resolves.toMatchObject({
    ok: false,
    status: 'unhealthy',
  });
});

it('does not ask an engine again that is known to be silent', async () => {
  const ping = vi.fn();
  const health = new DockerHealthService(
    {
      ping,
      readForPage: () =>
        Promise.reject(new Error('The container engine does not answer.')),
      errorMessage: (error: Error) => error.message,
    } as never,
    {} as never,
  );
  await expect(health.dockerHealth()).resolves.toEqual({
    ok: false,
    status: 'offline',
    message: 'The container engine does not answer.',
  });
  expect(ping).not.toHaveBeenCalled();
});
