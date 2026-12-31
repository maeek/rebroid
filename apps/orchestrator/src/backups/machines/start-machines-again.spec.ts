import { it, expect, vi } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { startMachinesAgain } from './start-machines-again';

it('starts the others and tells people only about refusals meant for them', async () => {
  const started: string[] = [];
  const warn = vi.fn();
  const machines = ['limited', 'broken', 'fine'].map((id) => ({
    id,
    name: `The ${id}`,
  }));

  const notRestarted = await startMachinesAgain(
    machines,
    async ({ id }) => {
      if (id === 'limited')
        throw new ConflictException('Open device limit reached (1/1).');
      if (id === 'broken') throw new Error('socket /run/secret.sock');
      started.push(id);
    },
    'a backup',
    { warn },
  );

  expect(started).toEqual(['fine']);
  expect(notRestarted).toEqual([
    { machine: machines[0], message: 'Open device limit reached (1/1).' },
    {
      machine: machines[1],
      message:
        'It could not be started. Check the orchestrator log for details.',
    },
  ]);
  expect(warn).toHaveBeenCalledWith(
    'Could not start broken again after a backup: socket /run/secret.sock',
  );
});
