import { describe, it, expect, vi } from 'vitest';
import {
  containerChangeRefusal,
  type ContainerChange,
} from './container-change-policy';

const changes = ['start', 'stop', 'remove', 'detach', 'change'] as const;

const owners = {
  'nobody but Docker': { kind: null, ownService: false },
  'a service of Rebroid': { kind: null, ownService: true },
  'nobody knows whom': { kind: null, ownService: null },
  'a device': { kind: 'android', ownService: false },
  'a machine': { kind: 'lab-machine', ownService: false, machine: true },
  'a machine that is gone': { kind: 'lab-machine', ownService: false },
  'a helper of Rebroid': { kind: 'platform', ownService: true },
} satisfies Record<
  string,
  { kind: string | null; ownService: boolean | null; machine?: boolean }
>;

const ask = (
  change: ContainerChange,
  owner: { kind: string | null; ownService: boolean | null; machine?: boolean },
  refusal: string | null = null,
) => {
  const access = vi.fn(async () =>
    owner.ownService === null ? null : { ownService: owner.ownService },
  );
  const hasMachine = vi.fn(async () => owner.machine ?? false);
  return {
    access,
    hasMachine,
    answer: containerChangeRefusal(change, {
      target: { kind: owner.kind, refusal },
      access,
      hasMachine,
    }),
  };
};

describe(containerChangeRefusal.name, () => {
  it.each<[keyof typeof owners, ContainerChange[]]>([
    ['nobody but Docker', [...changes]],
    ['a service of Rebroid', ['start']],
    ['nobody knows whom', ['start']],
    ['a device', ['stop', 'remove', 'detach']],
    ['a machine', []],
    ['a machine that is gone', ['stop', 'remove', 'detach']],
    ['a helper of Rebroid', ['stop', 'remove', 'detach']],
  ])('allows a container of %s only %j', async (owner, allowed) => {
    const answers = await Promise.all(
      changes.map((change) => ask(change, owners[owner]).answer),
    );
    expect(changes.filter((_, index) => answers[index] === null)).toEqual(
      allowed,
    );
  });

  it('says where to change a service of Rebroid instead', async () => {
    for (const change of ['stop', 'remove', 'detach'] as const)
      await expect(
        ask(change, owners['a service of Rebroid']).answer,
      ).resolves.toMatch(/Rebroid's own service.*Compose file/);
  });

  it('passes on what the engine refuses, and reads nothing else', async () => {
    const { answer, access, hasMachine } = ask(
      'start',
      owners['a machine'],
      'The orchestrator container cannot change its own state.',
    );
    await expect(answer).resolves.toMatch(/orchestrator container/);
    expect(access).not.toHaveBeenCalled();
    expect(hasMachine).not.toHaveBeenCalled();
  });
});
