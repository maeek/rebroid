import { describe, it, expect, vi } from 'vitest';
import type { AutomationCommandOutputMetadata } from '@rebroid/core/automation/definition';
import type { TargetCapability } from '@rebroid/core/automation/target-capabilities';
import { AutomationConditionService } from '../condition/automation-condition.service';
import { AutomationDefinitionNormalizerService } from './automation-definition-normalizer.service';

const output = (
  key: string,
  type: AutomationCommandOutputMetadata['type'] = 'string',
): AutomationCommandOutputMetadata => ({
  key,
  label: key,
  type,
  description: key,
});

const createService = () => {
  const registry = {
    normalizeInput: vi.fn((_uses: string, input: Record<string, unknown>) => ({
      ...input,
    })),
    inputSchemaFor: vi.fn(() => ({
      properties: { text: { type: 'string' }, message: { type: 'string' } },
    })),
    needsOf: vi.fn((_uses: string): string[] => []),
    outputsFor: vi.fn(() => [output('summary'), output('text')]),
  };
  const service = new AutomationDefinitionNormalizerService(
    registry as never,
    new AutomationConditionService(),
  );
  return { registry, service };
};

const machine = { key: 'machine', type: 'android', required: true };

/** A definition whose machine is Android, also when the test gives other inputs. */
const definition = (
  steps: unknown[],
  {
    inputs = [],
    ...extra
  }: { inputs?: unknown } & Record<string, unknown> = {},
) => ({
  apiVersion: 'rebroid.io/automation/v3',
  kind: 'Workflow',
  metadata: { name: 'Workflow' },
  spec: {
    steps,
    ...extra,
    inputs: Array.isArray(inputs) ? [machine, ...inputs] : inputs,
  },
});

const logStep = (id: string, message = 'hello') => ({
  id,
  uses: 'debug.log',
  with: { message },
});

const alwaysTrue = {
  groups: [
    {
      conditions: [
        { value: { source: 'literal', value: true }, operator: 'isTrue' },
      ],
    },
  ],
};

describe('AutomationDefinitionNormalizerService', () => {
  describe('steps against the declared type', () => {
    const step = (id: string, uses: string) => ({ id, uses, with: {} });
    const start = step('start', 'machine.start');
    const tap = step('tap', 'android.tap');
    const normalize = (type: string, steps: object[]) => {
      const { registry, service } = createService();
      const needs: Record<string, TargetCapability[]> = {
        'machine.start': ['start'],
        'machine.waitForState': ['state'],
        'debug.log': [],
      };
      registry.needsOf.mockImplementation((uses) => needs[uses] ?? ['android']);
      return service.normalize({
        ...definition(steps),
        spec: { inputs: [{ key: 'machine', type }], steps },
      });
    };

    it('takes the steps of the type and those that work anywhere', () => {
      for (const [type, steps] of [
        ['android', [tap, logStep('log')]],
        ['virtual-machine', [start, logStep('log')]],
      ] as const)
        expect(normalize(type, [...steps]).spec.steps).toHaveLength(2);
    });

    it('names the others', () => {
      expect(() => normalize('android', [tap, start])).toThrow(
        'This workflow is for Android. These steps do not work there: "start" (machine.start).',
      );
      const wait = {
        ...step('wait', 'machine.waitForState'),
        with: { state: 'guest-agent' },
      };
      expect(() => normalize('docker', [wait])).toThrow(
        '"wait" (machine.waitForState with the state "guest-agent")',
      );
      const taps = Array.from({ length: 8 }, (_, index) =>
        step(`tap-${index + 1}`, 'android.tap'),
      );
      expect(() => normalize('virtual-machine', [start, ...taps])).toThrow(
        'This workflow is for virtual machines. These steps do not work there: "tap-1" (android.tap), "tap-2" (android.tap), "tap-3" (android.tap), "tap-4" (android.tap), "tap-5" (android.tap) and 3 more.',
      );
    });
  });

  describe('step outcomes', () => {
    it('keeps outcomes, timeouts and outcome branches', () => {
      const { service } = createService();
      const result = service.normalize(
        definition([
          {
            ...logStep('tap'),
            timeoutMs: 5000,
            onSuccess: 'continue',
            onFailure: {
              steps: [
                logStep('note'),
                { id: 'retry', type: 'ref', target: 'tap', maxJumps: 3 },
              ],
            },
            onTimeout: 'stop',
            ignored: true,
          },
        ]),
      );
      expect(result.spec.steps[0]).toEqual({
        ...logStep('tap'),
        timeoutMs: 5000,
        onSuccess: 'continue',
        onFailure: {
          steps: [
            logStep('note'),
            { id: 'retry', type: 'ref', target: 'tap', maxJumps: 3 },
          ],
        },
        onTimeout: 'stop',
      });
    });

    it('accepts a bare list of steps as a branch', () => {
      const { service } = createService();
      const result = service.normalize(
        definition([{ ...logStep('tap'), onFailure: [logStep('note')] }]),
      );
      expect(result.spec.steps[0]).toMatchObject({
        onFailure: { steps: [logStep('note')] },
      });
    });

    it.each([
      [{ onFailure: 'retry' }, 'onFailure must be'],
      [{ onTimeout: { steps: [] } }, 'must contain steps'],
      [{ timeoutMs: 50 }, 'timeoutMs must be'],
      [{ timeoutMs: 1.5 }, 'timeoutMs must be'],
    ])('rejects %j', (extra, message) => {
      const { service } = createService();
      expect(() =>
        service.normalize(definition([{ ...logStep('tap'), ...extra }])),
      ).toThrow(message);
    });

    it('rejects duplicate ids inside outcome branches', () => {
      const { service } = createService();
      expect(() =>
        service.normalize(
          definition([{ ...logStep('tap'), onFailure: [logStep('tap')] }]),
        ),
      ).toThrow('Duplicate step id');
    });
  });

  describe('ref steps', () => {
    const conditionWith = (then: unknown[]) => ({
      id: 'check',
      type: 'condition',
      condition: alwaysTrue,
      then,
    });

    it.each([
      [
        'an earlier sibling',
        [
          logStep('open'),
          { id: 'back', type: 'ref', target: 'open', maxJumps: 3 },
        ],
      ],
      [
        'a step before its enclosing block',
        [
          logStep('open'),
          conditionWith([
            { id: 'back', type: 'ref', target: 'open', maxJumps: 3 },
          ]),
        ],
      ],
      [
        'its enclosing block',
        [
          conditionWith([
            { id: 'back', type: 'ref', target: 'check', maxJumps: 3 },
          ]),
        ],
      ],
    ])('accepts a jump to %s', (_label, steps) => {
      const { service } = createService();
      expect(() => service.normalize(definition(steps))).not.toThrow();
    });

    it.each([
      ['itself', [{ id: 'back', type: 'ref', target: 'back', maxJumps: 1 }]],
      [
        'a later step',
        [
          { id: 'back', type: 'ref', target: 'later', maxJumps: 1 },
          logStep('later'),
        ],
      ],
      [
        'a step inside a branch',
        [
          conditionWith([logStep('inner')]),
          { id: 'back', type: 'ref', target: 'inner', maxJumps: 1 },
        ],
      ],
      [
        'an unknown step',
        [
          logStep('open'),
          { id: 'back', type: 'ref', target: 'missing', maxJumps: 1 },
        ],
      ],
    ])('rejects a jump to %s', (_label, steps) => {
      const { service } = createService();
      expect(() => service.normalize(definition(steps))).toThrow(
        'Step "back" target must be an earlier step in its list or an enclosing block.',
      );
    });

    it.each([
      [{}, 'Step "back" maxJumps must be a positive integer.'],
      [{ maxJumps: 1001 }, 'Step "back" maxJumps must be 1000 or fewer.'],
    ])('bounds maxJumps %#', (extra, message) => {
      const { service } = createService();
      expect(() =>
        service.normalize(
          definition([
            logStep('open'),
            { id: 'back', type: 'ref', target: 'open', ...extra },
          ]),
        ),
      ).toThrow(message);
    });
  });

  describe('envelope', () => {
    it('rejects non-object definitions', () => {
      const { service } = createService();
      expect(() => service.normalize('nope')).toThrow(
        'Automation definition must be an object.',
      );
    });

    it('rejects unknown api versions and kinds', () => {
      const { service } = createService();
      for (const apiVersion of ['x', 'rebroid.io/automation/v1']) {
        expect(() =>
          service.normalize({ ...definition([logStep('a')]), apiVersion }),
        ).toThrow('apiVersion must be rebroid.io/automation/v3.');
      }
      expect(() =>
        service.normalize({ ...definition([logStep('a')]), kind: 'Other' }),
      ).toThrow('kind must be Workflow.');
    });

    it('reads format v2 by its own kind only', () => {
      const { service } = createService();
      const v2 = {
        ...definition([]),
        apiVersion: 'rebroid.io/automation/v2',
        kind: 'AndroidAutomation',
        spec: { steps: [{ id: 'pause', uses: 'android.wait', with: {} }] },
      };
      expect(service.normalize(v2)).toMatchObject({
        apiVersion: 'rebroid.io/automation/v3',
        kind: 'Workflow',
        spec: { inputs: [machine], steps: [{ uses: 'flow.wait' }] },
      });
      expect(() => service.normalize({ ...v2, kind: 'Workflow' })).toThrow(
        'kind must be AndroidAutomation.',
      );
    });

    it('names a newer release instead of the kind it does not know', () => {
      const { service } = createService();
      expect(() =>
        service.normalize({
          apiVersion: 'rebroid.io/automation/v4',
          kind: 'Later',
        }),
      ).toThrow('from a newer Rebroid release. Update Rebroid to import it.');
    });

    it('gives the new name of a step that format v3 calls differently', () => {
      const { service } = createService();
      expect(() =>
        service.normalize(definition([{ uses: ' android.wait ' }])),
      ).toThrow('"android.wait" is called "flow.wait" in this format.');
    });

    it.each([
      [undefined, 'metadata must be an object.'],
      [{ name: '   ' }, 'metadata.name is required.'],
      [{ name: 3 }, 'metadata.name is required.'],
    ])('rejects invalid metadata %p', (metadata, message) => {
      const { service } = createService();
      expect(() =>
        service.normalize({ ...definition([logStep('a')]), metadata }),
      ).toThrow(message);
    });

    it.each([undefined, {}, { steps: 'x' }, { steps: [] }])(
      'requires at least one step in spec %p',
      (spec) => {
        const { service } = createService();
        expect(() =>
          service.normalize({ ...definition([logStep('a')]), spec }),
        ).toThrow('spec.steps must contain at least one step.');
      },
    );
  });

  it('trims metadata and drops blank descriptions', () => {
    const { service } = createService();

    expect(
      service.normalize({
        ...definition([logStep('a')]),
        metadata: { name: '  Wake  ', description: '   ' },
      }),
    ).toEqual({
      apiVersion: 'rebroid.io/automation/v3',
      kind: 'Workflow',
      metadata: { name: 'Wake' },
      spec: { inputs: [machine], steps: [logStep('a')] },
    });
    expect(
      service.normalize({
        ...definition([logStep('a')]),
        metadata: { name: 'Wake', description: ' Wakes the device ' },
      }).metadata,
    ).toEqual({ name: 'Wake', description: 'Wakes the device' });
  });

  describe('action steps', () => {
    it('generates ids, trims uses, defaults missing with and delegates input normalization', () => {
      const { registry, service } = createService();

      const result = service.normalize(definition([{ uses: '  debug.log  ' }]));

      expect(result.spec.steps).toEqual([
        { id: 'debug-log-1', uses: 'debug.log', with: {} },
      ]);
      expect(registry.normalizeInput).toHaveBeenCalledWith('debug.log', {});
    });

    it('rejects non-object steps, missing uses and non-object with', () => {
      const { service } = createService();
      expect(() => service.normalize(definition(['step']))).toThrow(
        'Step 1 must be an object.',
      );
      expect(() =>
        service.normalize(definition([logStep('a'), { id: 'b', uses: ' ' }])),
      ).toThrow('Step 2 must define uses.');
      expect(() =>
        service.normalize(
          definition([{ id: 'a', uses: 'debug.log', with: [] }]),
        ),
      ).toThrow('Step "a" with must be an object.');
    });

    it('rejects duplicate step ids', () => {
      const { service } = createService();
      expect(() =>
        service.normalize(definition([logStep('same'), logStep('same')])),
      ).toThrow('Duplicate step id "same".');
    });

    it('binds outputs of earlier steps only', () => {
      const { service } = createService();
      const ref = {
        $ref: { source: 'stepOutput', stepId: 'first', outputKey: 'text' },
      };

      expect(
        service.normalize(
          definition([
            logStep('first'),
            { id: 'second', uses: 'debug.log', with: { message: ref } },
          ]),
        ).spec.steps[1],
      ).toEqual({ id: 'second', uses: 'debug.log', with: { message: ref } });
      expect(() =>
        service.normalize(
          definition([
            { id: 'second', uses: 'debug.log', with: { message: ref } },
            logStep('first'),
          ]),
        ),
      ).toThrow('must reference an earlier step');
    });
  });

  describe('workflow inputs', () => {
    const inputStep = (uses: string, field: string, key = 'marker') => ({
      id: 'step',
      uses,
      with: { [field]: { $input: key } },
    });

    const withInputs = (inputs: unknown) => ({
      ...definition([]),
      spec: { inputs, steps: [logStep('a')] },
    });

    it('keeps declared inputs and their references', () => {
      const { service } = createService();
      const inputs = [{ key: 'marker', type: 'secret', required: true }];

      expect(
        service.normalize(
          definition([inputStep('android.assertTextExists', 'text')], {
            inputs,
          }),
        ).spec,
      ).toEqual({
        inputs: [machine, ...inputs],
        steps: [
          {
            id: 'step',
            uses: 'android.assertTextExists',
            with: { text: { $input: 'marker' } },
          },
        ],
      });
    });

    it('writes the machine first and requires it, wherever the workflow declares it', () => {
      const { service } = createService();
      const title = { key: 'title', type: 'text' };
      const inputs = [title, { key: 'host', type: 'virtual-machine' }];
      expect(service.normalize(withInputs(inputs)).spec.inputs).toEqual([
        { key: 'host', type: 'virtual-machine', required: true },
        title,
      ]);
    });

    it('takes 32 values beside the machine', () => {
      const { service } = createService();
      const values = Array.from({ length: 33 }, (_, index) => ({
        key: `value_${index}`,
        type: 'text',
      }));
      const accepted = [machine, ...values.slice(1)];
      expect(service.normalize(withInputs(accepted)).spec.inputs).toEqual(
        accepted,
      );
      for (const inputs of [values, [machine, ...values]])
        expect(() => service.normalize(withInputs(inputs))).toThrow(
          'Declare at most 32 workflow inputs.',
        );
    });

    it.each([
      [
        [],
        'This workflow does not say what it runs on. Add an input with the key "machine" and one of the types android, docker, virtual-machine, container-workspace.',
      ],
      [
        [machine, { key: 'phone', type: 'android' }],
        'A workflow runs on one machine. Remove the input "phone".',
      ],
      [
        [{ ...machine, required: false }],
        'The machine input "machine" is always required and has no default.',
      ],
      [
        [{ ...machine, default: 'device-1' }],
        'The machine input "machine" is always required and has no default.',
      ],
      [
        [machine, { key: 'machine', type: 'text' }],
        'Invalid or duplicate declaration at spec.inputs[1].',
      ],
    ])('refuses the inputs %j', (inputs, message) => {
      const { service } = createService();
      expect(() => service.normalize(withInputs(inputs))).toThrow(message);
    });

    it('refuses a workflow without any inputs', () => {
      const { service } = createService();
      expect(() => service.normalize(withInputs(undefined))).toThrow(
        'This workflow does not say what it runs on.',
      );
    });

    it('refuses the machine as a value of a step', () => {
      const { service } = createService();
      expect(() =>
        service.normalize(
          definition([inputStep('debug.log', 'message', 'machine')]),
        ),
      ).toThrow(
        'Step "step" uses the machine input "machine" as a value. Use target.name or target.id instead.',
      );
    });

    it('rejects undeclared inputs and secrets outside text assertions', () => {
      const { service } = createService();
      const inputs = [{ key: 'marker', type: 'secret' }];

      expect(() =>
        service.normalize(
          definition([inputStep('android.assertTextExists', 'text', 'other')], {
            inputs,
          }),
        ),
      ).toThrow('Step "step" references an undeclared workflow input.');
      expect(() =>
        service.normalize(
          definition([inputStep('debug.log', 'message')], { inputs }),
        ),
      ).toThrow(
        'Secret inputs can only be used as the text of a UI text assertion.',
      );
    });
  });

  describe('condition steps', () => {
    it('normalizes condition, then and optional else branches', () => {
      const { service } = createService();

      const [step] = service.normalize(
        definition([
          {
            id: 'branch',
            type: 'condition',
            condition: alwaysTrue,
            then: [logStep('yes')],
          },
        ]),
      ).spec.steps;

      expect(step).toEqual({
        id: 'branch',
        type: 'condition',
        condition: alwaysTrue,
        then: [logStep('yes')],
      });
    });

    it('lets branch steps read the condition outputs but not sibling branches', () => {
      const { service } = createService();
      const parentRef = {
        $ref: { source: 'stepOutput', stepId: 'branch', outputKey: 'branch' },
      };

      expect(() =>
        service.normalize(
          definition([
            {
              id: 'branch',
              type: 'condition',
              condition: alwaysTrue,
              then: [
                { id: 'yes', uses: 'debug.log', with: { message: parentRef } },
              ],
              else: [logStep('no')],
            },
          ]),
        ),
      ).not.toThrow();
      expect(() =>
        service.normalize(
          definition([
            {
              id: 'branch',
              type: 'condition',
              condition: alwaysTrue,
              then: [logStep('yes')],
              else: [
                {
                  id: 'no',
                  uses: 'debug.log',
                  with: {
                    message: {
                      $ref: {
                        source: 'stepOutput',
                        stepId: 'yes',
                        outputKey: 'text',
                      },
                    },
                  },
                },
              ],
            },
          ]),
        ),
      ).toThrow('must reference an earlier step');
    });

    it('rejects empty branches, invalid expressions and unknown references', () => {
      const { service } = createService();
      const step = (overrides: Record<string, unknown>) =>
        definition([
          {
            id: 'branch',
            type: 'condition',
            condition: alwaysTrue,
            then: [logStep('yes')],
            ...overrides,
          },
        ]);

      expect(() => service.normalize(step({ then: [] }))).toThrow(
        'Step "branch" spec.steps[0].then must contain steps.',
      );
      expect(() => service.normalize(step({ else: 'x' }))).toThrow(
        'Step "branch" spec.steps[0].else must contain steps.',
      );
      expect(() => service.normalize(step({ condition: {} }))).toThrow(
        'spec.steps[0].condition.groups must be an array.',
      );
      expect(() =>
        service.normalize(
          step({
            condition: {
              groups: [
                {
                  conditions: [
                    {
                      value: { source: 'runContext', key: 'nope' },
                      operator: 'exists',
                    },
                  ],
                },
              ],
            },
          }),
        ),
      ).toThrow('key "nope" is unknown.');
    });
  });

  describe('switch steps', () => {
    const switchStep = (overrides: Record<string, unknown> = {}) => ({
      id: 'choose',
      type: 'switch',
      value: { source: 'runContext', key: ' targetProfileName ' },
      cases: [{ value: 'default', steps: [logStep('case-default')] }],
      ...overrides,
    });

    it('normalizes the value reference, cases and optional default', () => {
      const { service } = createService();

      expect(
        service.normalize(
          definition([switchStep({ default: [logStep('fallback')] })]),
        ).spec.steps[0],
      ).toEqual({
        id: 'choose',
        type: 'switch',
        value: { source: 'runContext', key: 'targetProfileName' },
        cases: [{ value: 'default', steps: [logStep('case-default')] }],
        default: [logStep('fallback')],
      });
    });

    it('rejects malformed cases and unknown value references', () => {
      const { service } = createService();
      expect(() =>
        service.normalize(definition([switchStep({ cases: {} })])),
      ).toThrow('Step "choose" cases must be an array.');
      expect(() =>
        service.normalize(definition([switchStep({ cases: ['x'] })])),
      ).toThrow('Step "choose" case 1 must be an object.');
      expect(() =>
        service.normalize(
          definition([switchStep({ cases: [{ value: 1, steps: [] }] })]),
        ),
      ).toThrow(
        'Step "choose" spec.steps[0].cases[0].steps must contain steps.',
      );
      expect(() =>
        service.normalize(
          definition([
            switchStep({
              value: { source: 'stepOutput', stepId: 'x', outputKey: 'y' },
            }),
          ]),
        ),
      ).toThrow(
        'spec.steps[0].value.stepId "x" must reference an earlier step.',
      );
    });
  });

  describe('repeat steps', () => {
    const repeatStep = (overrides: Record<string, unknown>) => ({
      id: 'loop',
      type: 'repeat',
      steps: [logStep('body')],
      ...overrides,
    });

    it('defaults maxIterations to count', () => {
      const { service } = createService();
      expect(
        service.normalize(definition([repeatStep({ count: 3 })])).spec.steps[0],
      ).toEqual({
        id: 'loop',
        type: 'repeat',
        count: 3,
        maxIterations: 3,
        steps: [logStep('body')],
      });
    });

    it('accepts a while predicate with an explicit maxIterations', () => {
      const { service } = createService();
      expect(
        service.normalize(
          definition([repeatStep({ while: alwaysTrue, maxIterations: 1000 })]),
        ).spec.steps[0],
      ).toEqual({
        id: 'loop',
        type: 'repeat',
        while: alwaysTrue,
        maxIterations: 1000,
        steps: [logStep('body')],
      });
    });

    it.each([
      [{}, 'Step "loop" must define count or while.'],
      [
        { count: 2, while: alwaysTrue },
        'Step "loop" cannot define both count and while.',
      ],
      [{ count: 0 }, 'Step "loop" count must be a positive integer.'],
      [{ count: 1.5 }, 'Step "loop" count must be a positive integer.'],
      [
        { while: alwaysTrue },
        'Step "loop" maxIterations must be a positive integer.',
      ],
      [{ count: 1001 }, 'Step "loop" maxIterations must be 1000 or fewer.'],
      [
        { count: 2, steps: [] },
        'Step "loop" spec.steps[0].steps must contain steps.',
      ],
    ])('rejects %p', (overrides, message) => {
      const { service } = createService();
      expect(() =>
        service.normalize(definition([repeatStep(overrides)])),
      ).toThrow(message);
    });

    it('publishes repeat outputs to later steps', () => {
      const { service } = createService();
      expect(() =>
        service.normalize(
          definition([
            repeatStep({ count: 1 }),
            {
              id: 'after',
              type: 'condition',
              condition: {
                groups: [
                  {
                    conditions: [
                      {
                        value: {
                          source: 'stepOutput',
                          stepId: 'loop',
                          outputKey: 'iterations',
                        },
                        operator: 'exists',
                      },
                    ],
                  },
                ],
              },
              then: [logStep('done')],
            },
          ]),
        ),
      ).not.toThrow();
    });
  });
});
