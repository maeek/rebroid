import { describe, it, expect, vi } from 'vitest';
import type { HealthContribution } from '../../health/contracts/health-contribution';
import type { SecurityAuditContribution } from '../../security-audit/contracts/security-audit-contribution.port';
import {
  needsFirewall,
  type WorkspaceNetwork,
} from '../runtime/workspace-policy';
import { settingsColumns } from '../templates/template-settings';
import { templateRequest } from '../testing/template-request';
import { ContainerWorkspacesHealthContribution } from './container-workspaces-health.contribution';
import { ContainerWorkspacesSecurityAuditContribution } from './container-workspaces-security-audit.contribution';

/** Templates that may reach these local networks, with an environment that the keyring does not open. */
const templatesWith = (...networks: string[][]) =>
  ({
    list: async () =>
      networks.map((localNetworks) => ({
        enabled: true,
        ...settingsColumns(
          'template',
          templateRequest({ settings: { network: { localNetworks } } })
            .settings,
        ),
        sealedEnvironment: 'sealed with another key',
      })),
  }) as never;

const countRunning = (count: number) =>
  ({ countRunning: async () => count }) as never;

describe('the health of container workspaces', () => {
  const setup = (
    firewallMissing: (network?: WorkspaceNetwork) => boolean,
    templates = templatesWith([]),
  ) => {
    const registered: HealthContribution[] = [];
    const unregister = vi.fn();
    const contribution = new ContainerWorkspacesHealthContribution(
      {
        register: (entry) => {
          registered.push(entry);
          return unregister;
        },
      },
      countRunning(2),
      templates,
      { firewallMissing } as never,
    );
    contribution.onModuleInit();
    return { contribution, entry: registered[0], unregister };
  };

  it.each([
    [false, true, 'healthy', 'Containers can start.'],
    [
      true,
      false,
      'unhealthy',
      'Containers cannot start because the firewall service is not available.',
    ],
  ])(
    'says whether they can start, with the firewall missing: %s',
    async (firewallMissing, ok, status, message) => {
      const { entry } = setup(() => firewallMissing);
      expect(entry.features).toEqual(['feature.container-workspaces']);
      await expect(entry.probe({} as never)).resolves.toEqual({
        'container-workspaces': {
          ok,
          status,
          message,
          details: { name: 'Containers', running: 2 },
        },
      });
    },
  );

  it('says that some cannot start where only their template needs the firewall', async () => {
    const { entry } = setup(
      (network) => network !== undefined && needsFirewall(network, true),
      templatesWith([], ['192.168.1.0/24']),
    );
    await expect(entry.probe({} as never)).resolves.toMatchObject({
      'container-workspaces': {
        ok: false,
        message:
          'Some containers cannot start because the firewall service is not available.',
      },
    });
  });

  it('goes with its module', () => {
    const { contribution, unregister } = setup(() => false);
    contribution.onModuleDestroy();
    expect(unregister).toHaveBeenCalledTimes(1);
  });
});

describe('the security check of the local network', () => {
  interface Deployment {
    allowLan: boolean;
    firewall: boolean;
    running: number;
    networks?: string[][];
  }

  it.each<[Deployment, string, string]>([
    [{ allowLan: false, firewall: true, running: 1 }, 'in_place', 'blocked'],
    [{ allowLan: false, firewall: false, running: 0 }, 'in_place', 'blocked'],
    [
      { allowLan: false, firewall: false, running: 2 },
      'attention',
      '2 running, no firewall',
    ],
    [
      {
        allowLan: false,
        firewall: true,
        running: 0,
        networks: [['10.0.0.0/8']],
      },
      'attention',
      'allowed for 1 template',
    ],
    [
      {
        allowLan: false,
        firewall: true,
        running: 0,
        networks: [['10.0.0.0/8'], [], ['192.168.1.0/24']],
      },
      'attention',
      'allowed for 2 templates',
    ],
    [{ allowLan: true, firewall: true, running: 0 }, 'attention', 'allowed'],
    [
      { allowLan: true, firewall: false, running: 0 },
      'attention',
      'allowed, no firewall',
    ],
  ])('rates %j', async (deployment, status, observed) => {
    const { allowLan, firewall, running, networks = [[]] } = deployment;
    const contributions: SecurityAuditContribution[] = [];
    const contribution = new ContainerWorkspacesSecurityAuditContribution(
      { getOrThrow: () => allowLan } as never,
      { isEnabled: () => firewall } as never,
      countRunning(running),
      templatesWith(...networks),
      contributions,
    );
    expect(contributions).toEqual([contribution]);
    expect(contribution.feature).toBe('feature.container-workspaces');
    await expect(contribution.checks()).resolves.toEqual([
      { id: 'workspace_lan_access', status, observed },
    ]);
  });
});
