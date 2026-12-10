import type { ContainerInspectInfo } from 'dockerode';
import { observeRuntimeContainer } from './container-runtime-observation';

const ref = {
  applicationId: 'app',
  runtimeId: 'container-id',
  networkName: 'app-network',
};

const inspect = (
  state: Partial<ContainerInspectInfo['State']>,
  patch: Partial<ContainerInspectInfo> = {},
) =>
  ({
    Id: ref.runtimeId,
    State: {
      Running: true,
      Status: 'running',
      Paused: false,
      Restarting: false,
      Dead: false,
      OOMKilled: false,
      ExitCode: 0,
      Error: '',
      StartedAt: '2026-12-10T10:00:00Z',
      FinishedAt: '0001-01-01T00:00:00Z',
      ...state,
    },
    Config: {
      Labels: {
        'com.rebroid.managed': 'true',
        'com.rebroid.application-id': ref.applicationId,
        'com.rebroid.component': 'runtime',
      },
    },
    NetworkSettings: {
      Networks: { [ref.networkName]: { IPAddress: '172.20.0.2' } },
    },
    ...patch,
  }) as unknown as ContainerInspectInfo;

describe('observeRuntimeContainer', () => {
  it('reports a verified running runtime with its device address', () => {
    expect(observeRuntimeContainer(inspect({}), ref)).toMatchObject({
      exists: true,
      identityVerified: true,
      running: true,
      phase: 'running',
      startedAt: '2026-12-10T10:00:00Z',
      address: '172.20.0.2',
    });
  });

  it('rejects identity when the id or labels belong to something else', () => {
    expect(
      observeRuntimeContainer(inspect({}, { Id: 'other' }), ref)
        .identityVerified,
    ).toBe(false);
    expect(
      observeRuntimeContainer(
        inspect({}, { Config: { Labels: {} } as never }),
        ref,
      ).identityVerified,
    ).toBe(false);
  });

  it('classifies settled and unsettled phases', () => {
    expect(
      observeRuntimeContainer(
        inspect({ Running: false, Status: 'exited', ExitCode: 137 }),
        ref,
      ),
    ).toMatchObject({ phase: 'stopped', running: false, exitCode: 137 });
    expect(
      observeRuntimeContainer(inspect({ Paused: true, Status: 'paused' }), ref),
    ).toMatchObject({ phase: 'transitioning', running: true, paused: true });
    expect(
      observeRuntimeContainer(inspect({ Restarting: true }), ref),
    ).toMatchObject({ phase: 'transitioning', running: false });
  });

  it('only reports IPv4 addresses on the device network', () => {
    expect(
      observeRuntimeContainer(
        inspect({}, { NetworkSettings: { Networks: {} } as never }),
        ref,
      ).address,
    ).toBeNull();
    expect(
      observeRuntimeContainer(
        inspect(
          {},
          {
            NetworkSettings: {
              Networks: { [ref.networkName]: { IPAddress: '' } },
            } as never,
          },
        ),
        ref,
      ).address,
    ).toBeNull();
  });
});
