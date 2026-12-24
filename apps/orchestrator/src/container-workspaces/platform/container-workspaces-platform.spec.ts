import type { HealthContribution } from '../../health/contracts/health-contribution';
import type { SecurityAuditContribution } from '../../security-audit/contracts/security-audit-contribution.port';
import { ContainerWorkspacesHealthContribution } from './container-workspaces-health.contribution';
import { ContainerWorkspacesSecurityAuditContribution } from './container-workspaces-security-audit.contribution';

const countRunning = (count: number) =>
  ({ countRunning: async () => count }) as never;

describe('the health of container workspaces', () => {
  const setup = (firewallMissing: boolean) => {
    const registered: HealthContribution[] = [];
    const unregister = jest.fn();
    const contribution = new ContainerWorkspacesHealthContribution(
      {
        register: (entry) => {
          registered.push(entry);
          return unregister;
        },
      },
      countRunning(2),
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
      const { entry } = setup(firewallMissing);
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

  it('goes with its module', () => {
    const { contribution, unregister } = setup(false);
    contribution.onModuleDestroy();
    expect(unregister).toHaveBeenCalledTimes(1);
  });
});

describe('the security check of the local network', () => {
  it.each([
    [{ allowLan: false, firewall: true, running: 1 }, 'in_place', 'blocked'],
    [{ allowLan: false, firewall: false, running: 0 }, 'in_place', 'blocked'],
    [
      { allowLan: false, firewall: false, running: 2 },
      'attention',
      '2 running, no firewall',
    ],
    [{ allowLan: true, firewall: true, running: 0 }, 'attention', 'allowed'],
    [
      { allowLan: true, firewall: false, running: 0 },
      'attention',
      'allowed, no firewall',
    ],
  ])('rates %j', async ({ allowLan, firewall, running }, status, observed) => {
    const contributions: SecurityAuditContribution[] = [];
    const contribution = new ContainerWorkspacesSecurityAuditContribution(
      { getOrThrow: () => allowLan } as never,
      { isEnabled: () => firewall } as never,
      countRunning(running),
      contributions,
    );
    expect(contributions).toEqual([contribution]);
    expect(contribution.feature).toBe('feature.container-workspaces');
    await expect(contribution.checks()).resolves.toEqual([
      { id: 'workspace_lan_access', status, observed },
    ]);
  });
});
