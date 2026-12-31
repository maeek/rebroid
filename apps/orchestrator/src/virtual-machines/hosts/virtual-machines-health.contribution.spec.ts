import { describe, it, expect, vi } from 'vitest';
import { HealthContributionRegistry } from '../../health/health-contribution.registry';
import { OrchestratorDiagnosticsService } from '../../health/orchestrator-diagnostics.service';
import type {
  HostConsoleStatus,
  HostSummary,
} from '@rebroid/libvirt-adapter/contracts';
import { hostHealth } from './host-health';
import { VirtualMachinesHealthContribution } from './virtual-machines-health.contribution';

const since = new Date('2026-01-02T03:04:05.000Z');
const connected: HostSummary = {
  id: 'local',
  name: 'This host',
  kind: 'local',
  enabled: true,
  agent: null,
  openEnrolment: null,
  ssh: null,
  state: {
    state: 'connected',
    since,
    info: {
      hostname: 'kvm-host',
      libvirtVersion: '10.2.0',
      qemuVersion: '8.2.0',
      kvm: true,
    },
  },
};
const failedAt = new Date('2026-01-02T04:00:00.000Z');
const noConsole: HostConsoleStatus = { lastFailure: null, sshSession: 'n/a' };
const unreachable: HostSummary = {
  id: 'remote-1',
  name: 'Rack 2',
  kind: 'ssh',
  enabled: true,
  agent: null,
  openEnrolment: null,
  ssh: {
    address: 'kvm.example.com',
    port: 22,
    username: 'root',
    pinnedFingerprint: null,
    presentedFingerprint: null,
    keyAuthorized: true,
  },
  state: {
    state: 'unreachable',
    since,
    reason: {
      code: 'connection-refused',
      message: 'The host refused the connection.',
    },
  },
};

describe('host health entries', () => {
  it('maps each state to a status and keeps the real state and details', () => {
    expect(hostHealth(connected, noConsole)).toEqual({
      ok: true,
      status: 'healthy',
      message: 'Connected',
      details: {
        hostId: 'local',
        name: 'This host',
        kind: 'local',
        state: 'connected',
        since: since.toISOString(),
        info: {
          hostname: 'kvm-host',
          libvirtVersion: '10.2.0',
          qemuVersion: '8.2.0',
          kvm: true,
        },
        console: noConsole,
      },
    });
    expect(hostHealth(unreachable, noConsole)).toMatchObject({
      ok: false,
      status: 'offline',
      message: 'The host refused the connection.',
      details: { state: 'unreachable', reason: { code: 'connection-refused' } },
    });
    const cases: Array<[HostSummary['state'], string, boolean]> = [
      [{ state: 'disabled' }, 'disabled', true],
      [{ state: 'connecting', since }, 'unhealthy', false],
      [
        {
          state: 'unsupported',
          since,
          reason: { code: 'version-unsupported', message: 'Too old.' },
        },
        'unhealthy',
        false,
      ],
      [{ state: 'not-enrolled', since }, 'unhealthy', false],
      [
        {
          state: 'host-key-changed',
          since,
          reason: { code: 'host-key-changed', message: 'Key changed.' },
        },
        'unhealthy',
        false,
      ],
    ];
    for (const [state, status, ok] of cases) {
      expect(hostHealth({ ...connected, state }, noConsole)).toMatchObject({
        status,
        ok,
        details: { state: state.state },
      });
    }
  });

  it('says so when a connected host has no KVM', () => {
    const noKvm: HostSummary = {
      ...connected,
      state: {
        state: 'connected',
        since,
        info: {
          hostname: 'h',
          libvirtVersion: '10.2.0',
          qemuVersion: '8.2.0',
          kvm: false,
        },
      },
    };
    expect(hostHealth(noKvm, noConsole)).toMatchObject({
      ok: true,
      message: 'Connected without KVM',
    });
  });
});

describe('VirtualMachinesHealthContribution', () => {
  const setup = () => {
    let enabled = false;
    const subscribers = new Set<() => void>();
    const features = {
      isEnabled: (key: string) => enabled && key === 'feature.virtual-machines',
      isInstalled: () => true,
      subscribe: (subscriber: () => void) => {
        subscribers.add(subscriber);
        return () => subscribers.delete(subscriber);
      },
    };
    const registry = new HealthContributionRegistry(features as never);
    const healthy = {
      ok: true,
      status: 'healthy',
      message: 'Healthy',
    } as const;
    const diagnostics = new OrchestratorDiagnosticsService(
      {
        displaySidecarSummaryHealth: vi.fn().mockResolvedValue(healthy),
        dockerHealth: vi.fn().mockResolvedValue(healthy),
        runtimeSuitabilityHealth: vi.fn().mockResolvedValue(healthy),
        displaySidecarHealth: vi.fn().mockResolvedValue(healthy),
      } as never,
      { health: vi.fn().mockResolvedValue(healthy) } as never,
      { health: vi.fn().mockResolvedValue(healthy) } as never,
      { subscribeDiagnosticInputs: () => () => undefined } as never,
      features as never,
      registry,
    );
    const hosts = {
      list: () => [connected, unreachable],
      subscribe: vi.fn(),
      consoleStatus: (hostId: string): HostConsoleStatus =>
        hostId === 'remote-1'
          ? {
              lastFailure: {
                reason: 'console_forwarding_refused',
                at: failedAt,
              },
              sshSession: 'idle',
            }
          : noConsole,
    };
    const contribution = new VirtualMachinesHealthContribution(registry, hosts);
    contribution.onModuleInit();
    return {
      diagnostics,
      contribution,
      toggle: (on: boolean) => {
        enabled = on;
        subscribers.forEach((subscriber) => subscriber());
      },
    };
  };

  it('shows one entry per host under libvirt only while the feature is on, and never changes ok', async () => {
    const { diagnostics, toggle } = setup();
    expect((await diagnostics.read(false)).services).not.toHaveProperty(
      'libvirt',
    );

    toggle(true);
    const reading = await diagnostics.read(false);
    expect((reading.services as Record<string, unknown>).libvirt).toMatchObject(
      {
        local: { status: 'healthy' },
        'remote-1': { status: 'offline' },
      },
    );
    // An offline host does not make the orchestrator unhealthy or block device pages.
    expect(reading.ok).toBe(true);

    toggle(false);
    expect((await diagnostics.read(false)).services).not.toHaveProperty(
      'libvirt',
    );
  });

  it('adds each host’s console status to its entry without changing its status or ok', async () => {
    const { diagnostics, toggle } = setup();
    toggle(true);
    const libvirt = (await diagnostics.read(false))
      .services as unknown as Record<
      string,
      Record<string, { status: string; details: Record<string, unknown> }>
    >;

    expect(libvirt.libvirt.local.details.console).toEqual({
      lastFailure: null,
      sshSession: 'n/a',
    });
    expect(libvirt.libvirt['remote-1'].details.console).toEqual({
      lastFailure: {
        reason: 'console_forwarding_refused',
        at: failedAt.toISOString(),
      },
      sshSession: 'idle',
    });
    expect(libvirt.libvirt.local.status).toBe('healthy');
  });

  it('removes its contribution on shutdown', async () => {
    const { diagnostics, contribution, toggle } = setup();
    toggle(true);
    contribution.onModuleDestroy();
    expect((await diagnostics.read(false)).services).not.toHaveProperty(
      'libvirt',
    );
  });
});
