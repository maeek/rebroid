import type { AutomationCommandOutputMetadata } from '@rebroid/core/automation/definition';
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
    normalizeInput: jest.fn(
      (_uses: string, input: Record<string, unknown>) => ({
        ...input,
      }),
    ),
    inputSchemaFor: jest.fn(() => ({
      properties: { text: { type: 'string' }, message: { type: 'string' } },
    })),
    needsOf: jest.fn((_uses: string): string[] => []),
    outputsFor: jest.fn(() => [output('summary'), output('text')]),
  };
  const service = new AutomationDefinitionNormalizerService(
    registry as never,
    new AutomationConditionService(),
  );
  return { registry, service };
};

const definition = (steps: unknown[], extra: Record<string, unknown> = {}) => ({
  apiVersion: 'rebroid.io/automation/v2',
  kind: 'AndroidAutomation',
  metadata: { name: 'Workflow' },
  spec: { steps, ...extra },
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
  it('refuses steps that no single machine can run and names them', () => {
    const { registry, service } = createService();
    registry.needsOf.mockImplementation((uses) =>
      uses === 'machine.start' ? ['start'] : ['android'],
    );
    const start = { id: 'start', uses: 'machine.start', with: {} };
    const tap = { id: 'tap', uses: 'android.tap', with: {} };
    expect(service.normalize(definition([start])).spec.steps).toHaveLength(1);
    expect(() => service.normalize(definition([start, tap]))).toThrow(
      'a device cannot run "start" (machine.start) and a virtual machine cannot run "tap" (android.tap).',
    );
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
        ).toThrow('apiVersion must be rebroid.io/automation/v2.');
      }
      expect(() =>
        service.normalize({ ...definition([logStep('a')]), kind: 'Other' }),
      ).toThrow('kind must be AndroidAutomation.');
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

  it('trims metadata, drops blank descriptions and omits empty inputs', () => {
    const { service } = createService();

    expect(
      service.normalize({
        ...definition([logStep('a')]),
        metadata: { name: '  Wake  ', description: '   ' },
      }),
    ).toEqual({
      apiVersion: 'rebroid.io/automation/v2',
      kind: 'AndroidAutomation',
      metadata: { name: 'Wake' },
      spec: { steps: [logStep('a')] },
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

    it('keeps declared inputs and their references', () => {
      const { service } = createService();
      const inputs = [{ key: 'marker', type: 'secret', required: true }];

      expect(
        service.normalize(
          definition([inputStep('assert.textExists', 'text')], { inputs }),
        ).spec,
      ).toEqual({
        inputs,
        steps: [
          {
            id: 'step',
            uses: 'assert.textExists',
            with: { text: { $input: 'marker' } },
          },
        ],
      });
    });

    it('rejects undeclared inputs and secrets outside text assertions', () => {
      const { service } = createService();
      const inputs = [{ key: 'marker', type: 'secret' }];

      expect(() =>
        service.normalize(
          definition([inputStep('assert.textExists', 'text', 'other')], {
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
