import { EgressRouteConflictError } from '../../docker/contracts/docker-egress-networks.port';
import {
  EgressRestartAttachError,
  restartAttach,
  type RestartAttachDocker,
} from './egress-restart-attach';

const input = {
  containerId: 'vpn-id',
  containerName: 'surfshark',
  networkName: 'rebroid-egress-0809559347ac',
  ipv4: '172.23.0.2',
};

/** A VPN container whose tunnel routes refuse a new interface while it runs. */
const fakeDocker = () => {
  const calls: string[] = [];
  let running = true;
  const docker = {
    listNamespaceDependents: jest.fn<
      ReturnType<RestartAttachDocker['listNamespaceDependents']>,
      Parameters<RestartAttachDocker['listNamespaceDependents']>
    >(async () => [
      { id: 'tx-id', name: 'transmission', running: true },
      { id: 'sonarr-id', name: 'sonarr', running: true },
      { id: 'idle-id', name: 'idle', running: false },
      { id: 'radarr-id', name: 'radarr', running: true },
    ]),
    stopContainer: jest.fn<Promise<void>, [string, number]>(async (id) => {
      calls.push(`stop ${id}`);
      if (id === 'vpn-id') running = false;
    }),
    attachContainer: jest.fn<
      ReturnType<RestartAttachDocker['attachContainer']>,
      Parameters<RestartAttachDocker['attachContainer']>
    >(async (id, network, ip) => {
      calls.push(`attach ${id} ${network} ${ip}`);
      if (running) throw new EgressRouteConflictError(network, ip, null);
      return [];
    }),
    startContainer: jest.fn<Promise<void>, [string]>(async (id) => {
      calls.push(`start ${id}`);
      if (id === 'vpn-id') running = true;
    }),
    restartContainer: jest.fn<Promise<void>, [string]>(async (id) => {
      calls.push(`restart ${id}`);
    }),
  };
  return { docker, calls };
};

const noWait = () => Promise.resolve();

describe('restartAttach', () => {
  it('stops the VPN container, attaches the network with its address, starts it and restarts the running containers that share its network', async () => {
    const { docker, calls } = fakeDocker();

    await expect(
      restartAttach(docker, input, { wait: noWait }),
    ).resolves.toEqual({
      restarted: ['transmission', 'sonarr', 'radarr'],
      notRestarted: [],
    });
    expect(calls).toEqual([
      'stop vpn-id',
      'attach vpn-id rebroid-egress-0809559347ac 172.23.0.2',
      'start vpn-id',
      'restart tx-id',
      'restart sonarr-id',
      'restart radarr-id',
    ]);
  });

  it('starts the VPN container again when the attach fails, then reports the attach failure', async () => {
    const { docker, calls } = fakeDocker();
    docker.attachContainer.mockRejectedValue(
      new Error('(HTTP code 500) server error - no such network'),
    );

    const error = await restartAttach(docker, input, { wait: noWait }).catch(
      (failure: unknown) => failure,
    );

    expect(error).toBeInstanceOf(EgressRestartAttachError);
    expect((error as Error).message).toBe(
      'Could not attach surfshark to network rebroid-egress-0809559347ac. surfshark is running again.',
    );
    expect(calls).toEqual([
      'stop vpn-id',
      'start vpn-id',
      'restart tx-id',
      'restart sonarr-id',
      'restart radarr-id',
    ]);
  });

  it('tries to start the VPN container again and says it is stopped when that fails too', async () => {
    const { docker, calls } = fakeDocker();
    docker.startContainer.mockRejectedValue(
      new Error('(HTTP code 500) server error - /dev/net/tun: no such device'),
    );

    const error = await restartAttach(docker, input, { wait: noWait }).catch(
      (failure: unknown) => failure,
    );

    expect((error as EgressRestartAttachError).containerStopped).toBe(true);
    expect((error as Error).message).toBe(
      'Rebroid attached network rebroid-egress-0809559347ac but could not start surfshark again. surfshark is stopped: start it yourself.',
    );
    expect(calls.filter((call) => call.startsWith('start'))).toHaveLength(0);
    expect(docker.startContainer).toHaveBeenCalledTimes(2);
    expect(docker.restartContainer).not.toHaveBeenCalled();
  });

  it('restarts every other dependent when one fails and reports which failed', async () => {
    const { docker } = fakeDocker();
    docker.restartContainer.mockImplementation(async (id) => {
      if (id === 'sonarr-id') throw new Error('container is paused');
    });

    await expect(
      restartAttach(docker, input, { wait: noWait }),
    ).resolves.toEqual({
      restarted: ['transmission', 'radarr'],
      notRestarted: [
        {
          name: 'sonarr',
          reason: 'Docker could not restart it; the orchestrator log says why.',
          detail: 'container is paused.',
        },
      ],
    });
  });

  it('attaches a stopped container without starting it', async () => {
    const { docker, calls } = fakeDocker();
    await docker.stopContainer('vpn-id', 0);
    calls.length = 0;

    await restartAttach(docker, { ...input, running: false }, { wait: noWait });

    expect(calls).toEqual([
      'attach vpn-id rebroid-egress-0809559347ac 172.23.0.2',
    ]);
  });
});
