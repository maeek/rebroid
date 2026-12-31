import { it, expect } from 'vitest';
import { z } from 'zod';
import { defineAutomationCommand } from './automation-command.types';

const description = {
  uses: 'test.command',
  label: 'Test',
  description: 'Test.',
  requiredPermissions: [],
  schema: z.object({}),
};

it('types the ports of a command by what it declares', () => {
  const command = defineAutomationCommand({
    ...description,
    needs: ['pointer'],
    execute: async (_input, context) => {
      await context.pointer.tap(1, 2);
      // @ts-expect-error The command did not declare that it reads the screen.
      void context.screen;
      return { summary: 'Done.' };
    },
  });
  defineAutomationCommand({
    ...description,
    needs: [],
    execute: async (_input, context) => {
      // @ts-expect-error A command without needs gets no port at all.
      void context.pointer;
      return { summary: 'Done.' };
    },
  });
  // @ts-expect-error Every command says what it needs.
  defineAutomationCommand({
    ...description,
    execute: async () => ({ summary: 'Done.' }),
  });
  expect(command.needs).toEqual(['pointer']);
});
