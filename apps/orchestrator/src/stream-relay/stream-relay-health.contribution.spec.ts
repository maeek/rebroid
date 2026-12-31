import { it, expect, vi } from 'vitest';
import type { HealthContribution } from '../health/contracts/health-contribution';
import type { StreamRelayHealth } from './contracts/stream-relay.port';
import { StreamRelayHealthContribution } from './stream-relay-health.contribution';

const setup = (health: StreamRelayHealth) => {
  const registered: HealthContribution[] = [];
  const unregister = vi.fn();
  const contribution = new StreamRelayHealthContribution(
    {
      register: (entry) => {
        registered.push(entry);
        return unregister;
      },
    },
    {
      installed: health !== 'not-installed',
      health: async () => health,
    },
  );
  contribution.onModuleInit();
  return { contribution, registered, unregister };
};

it('shows nothing where the relay is not installed', () => {
  const { contribution, registered } = setup('not-installed');
  expect(registered).toEqual([]);
  expect(() => contribution.onModuleDestroy()).not.toThrow();
});

it.each([
  ['ok', true, 'healthy', 'The stream relay is responding.'],
  ['unavailable', false, 'unhealthy', 'The stream relay does not answer.'],
] as const)(
  'reports a relay that is %s',
  async (health, ok, status, message) => {
    const { registered } = setup(health);
    expect(registered).toHaveLength(1);
    expect(registered[0]).toMatchObject({
      key: 'stream-relay',
      features: [
        'feature.virtual-machines',
        'feature.container-workspaces',
        'feature.remote-desktops',
      ],
    });
    await expect(registered[0].probe({} as never)).resolves.toEqual({
      'stream-relay': {
        ok,
        status,
        message,
        details: { name: 'Stream relay' },
      },
    });
  },
);

it('goes with its module', () => {
  const { contribution, unregister } = setup('ok');
  contribution.onModuleDestroy();
  expect(unregister).toHaveBeenCalledTimes(1);
});
