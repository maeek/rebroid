import { expect, it } from 'vitest';
import {
  assertSecretsStaySecret,
  resolveWorkflowRunInput,
} from './workflow-run-input';

it('gives an object to the other workflow as the text that its inputs take', () => {
  const host = { id: 'lab' };
  const { inputs } = resolveWorkflowRunInput(
    {
      workflow: { id: 'other' },
      inputs: {
        host: {
          $ref: { source: 'stepOutput', stepId: 'hosts', outputKey: 'host' },
        },
        branch: 'main',
      },
    },
    () => host,
  );
  expect(inputs).toEqual({ host: JSON.stringify(host), branch: 'main' });
});

it('leaves out an optional input that the run was started without', () => {
  const { inputs } = resolveWorkflowRunInput(
    { workflow: { id: 'other' }, inputs: { branch: { $input: 'branch' } } },
    () => undefined,
  );
  expect(inputs).toEqual({});
});

it('gives a secret only to a secret input', () => {
  const pass = (type: 'text' | 'secret') =>
    assertSecretsStaySecret({ key: { $input: 'token' } }, new Set(['token']), [
      { key: 'key', type },
    ]);
  expect(() => pass('secret')).not.toThrow();
  expect(() => pass('text')).toThrow(
    '"key" of the other workflow is not a secret one',
  );
});
