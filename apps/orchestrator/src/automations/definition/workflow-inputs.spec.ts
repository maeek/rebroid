import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import {
  patchWorkflowSecrets,
  resolveWorkflowInputs,
  textInputOverrides,
  workflowInputDeclarations,
} from './workflow-inputs';

const workflow = {
  id: 'workflow',
  ownerUserId: 'owner',
  inputSecretsJson: '{}',
};
const definition: AutomationDefinition = {
  apiVersion: 'rebroid.io/automation/v3',
  kind: 'Workflow',
  metadata: { name: 'Check' },
  spec: {
    inputs: [
      { key: 'marker', type: 'secret', required: true },
      { key: 'title', type: 'text', default: 'Default' },
    ],
    steps: [],
  },
};
const notAnInput =
  '"machine" is the machine of the run. Send it as target or targetDeviceId, not in inputs.';

describe('workflow input binding', () => {
  const original = process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
  beforeEach(() => {
    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = '11'.repeat(32);
  });
  afterEach(() => {
    if (original === undefined)
      delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
    else process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = original;
  });

  it('preserves omitted secrets across edits and key rotation and separates owner and binding identities', () => {
    const value = '  synthetic private marker ';
    const saved = {
      ...workflow,
      inputSecretsJson: patchWorkflowSecrets(workflow, definition, {
        marker: value,
      }),
    };
    expect(saved.inputSecretsJson).not.toContain(value);
    expect(patchWorkflowSecrets(saved, definition, undefined)).toBe(
      saved.inputSecretsJson,
    );
    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = [
      '22'.repeat(32),
      '11'.repeat(32),
    ].join(',');
    expect(resolveWorkflowInputs(saved, definition)).toEqual({
      marker: value,
      title: 'Default',
    });
    expect(() =>
      resolveWorkflowInputs({ ...saved, ownerUserId: 'other' }, definition),
    ).toThrow('could not be opened');
    expect(() =>
      resolveWorkflowInputs({ ...saved, id: 'other' }, definition),
    ).toThrow('could not be opened');
    expect(patchWorkflowSecrets(saved, definition, { marker: null })).toBe(
      '{}',
    );
    expect(() =>
      patchWorkflowSecrets(saved, definition, { marker: '' }),
    ).toThrow('nonempty');
    const replaced = {
      ...saved,
      inputSecretsJson: patchWorkflowSecrets(saved, definition, {
        marker: 'changed',
      }),
    };
    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = '22'.repeat(32);
    expect(resolveWorkflowInputs(replaced, definition).marker).toBe('changed');
    expect(() => resolveWorkflowInputs(saved, definition)).toThrow(
      'key is unavailable',
    );
  });

  it('never asks for a value of the machine, and accepts none', () => {
    const inputs = [
      { key: 'machine', type: 'android', required: true } as const,
      { key: 'title', type: 'text', default: 'Default' } as const,
    ];
    const withMachine = { ...definition, spec: { inputs, steps: [] } };
    expect(resolveWorkflowInputs(workflow, withMachine)).toEqual({
      title: 'Default',
    });
    expect(() =>
      resolveWorkflowInputs(workflow, withMachine, { machine: 'device-1' }),
    ).toThrow(notAnInput);
    expect(() =>
      textInputOverrides({ machine: 'device-1' }, withMachine),
    ).toThrow(notAnInput);
    expect(() =>
      patchWorkflowSecrets(workflow, withMachine, { machine: 'device-1' }),
    ).toThrow(notAnInput);
  });

  it('lets go of a secret saved under a key that names the machine now', () => {
    const inputs = [{ key: 'machine', type: 'android', required: true }];
    const changed = { ...definition, spec: { inputs, steps: [] } } as never;
    const saved = { ...workflow, inputSecretsJson: '{"machine":"sealed"}' };
    expect(
      patchWorkflowSecrets(saved, changed, { machine: null }, 'explicit'),
    ).toBe('{}');
  });

  it('validates required and supplied values before admission', () => {
    expect(() => resolveWorkflowInputs(workflow, definition)).toThrow('marker');
    expect(() =>
      resolveWorkflowInputs(workflow, definition, { marker: '' }),
    ).toThrow('marker');
    expect(() =>
      resolveWorkflowInputs(workflow, definition, { marker: null as never }),
    ).toThrow('marker');
    expect(() =>
      resolveWorkflowInputs(workflow, definition, { undeclared: 'extra' }),
    ).toThrow('Only declared');
    expect(
      resolveWorkflowInputs(workflow, definition, {
        marker: 'once',
        title: 'custom',
      }),
    ).toEqual({ marker: 'once', title: 'custom' });
    for (const invalid of [
      [{ key: 'constructor', type: 'text' }],
      [{ key: 'Example', type: ['text'] }],
      [
        { key: 'Repeated', type: 'text' },
        { key: 'Repeated', type: 'text' },
      ],
    ])
      expect(() => workflowInputDeclarations(invalid)).toThrow('Invalid');
  });
});
