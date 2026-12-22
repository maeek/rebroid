import { ConflictException } from '@nestjs/common';
import { startDevicesAgain } from './start-devices-again';

it('starts the others and tells people only about refusals meant for them', async () => {
  const started: string[] = [];
  const warn = jest.fn();
  const start = async (id: string) => {
    if (id === 'limited')
      throw new ConflictException('Open device limit reached (1/1).');
    if (id === 'broken') throw new Error('socket /run/secret.sock');
    started.push(id);
  };

  const notRestarted = await startDevicesAgain(
    { start } as never,
    ['limited', 'broken', 'fine'].map((id) => ({ id, name: `The ${id}` })),
    'a backup',
    { warn },
  );

  expect(started).toEqual(['fine']);
  expect(notRestarted).toEqual([
    {
      deviceId: 'limited',
      name: 'The limited',
      message: 'Open device limit reached (1/1).',
    },
    {
      deviceId: 'broken',
      name: 'The broken',
      message:
        'The device could not be started. Check the orchestrator log for details.',
    },
  ]);
  expect(warn).toHaveBeenCalledWith(
    'Could not start broken again after a backup: socket /run/secret.sock',
  );
});
