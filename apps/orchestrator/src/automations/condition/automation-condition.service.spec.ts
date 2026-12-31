import { describe, it, expect } from 'vitest';
import type {
  AutomationConditionExpression,
  AutomationValueRef,
} from '@rebroid/core/automation/definition';
import { runContextOutputs } from '@rebroid/core/automation/metadata';
import type {
  AndroidAutomationApplication,
  ManagedAutomationApplication,
} from '../../android-apps/contracts/android-apps-automation.port';
import { AndroidApplicationStatus } from '../../android-apps/contracts/android-application-status';
import { ApplicationProfileMode } from '../../android-apps/contracts/application-profile-mode';
import { deviceConditionValues } from '../../android-apps/workflows/android-workflow-target';
import { AutomationConditionService } from './automation-condition.service';

const service = new AutomationConditionService();

const managedApp: ManagedAutomationApplication = {
  id: 'device-1',
  name: 'Pixel',
  ownerUserId: 'user-1',
  status: AndroidApplicationStatus.Running,
  statusMessage: null,
  profileMode: ApplicationProfileMode.Persistent,
  profileName: 'work',
  containerId: 'container-1',
  containerName: 'rebroid-device-1',
  networkName: 'rebroid-net',
  adbPort: 5555,
  lastStartedAt: null,
  networkPolicyEnabled: false,
  networkPolicyAllowCidrs: '',
  networkPolicyAllowInternet: true,
};

const conditionTarget = (app: AndroidAutomationApplication) => ({
  conditionValues: () => deviceConditionValues(app),
});

const state = (overrides: Record<string, unknown> = {}) =>
  ({
    runId: 'run-1',
    trigger: 'manual',
    targetProfileMode: 'persistent',
    targetProfileName: 'work',
    target: conditionTarget(managedApp),
    outputsByStepId: new Map<string, Record<string, unknown> | null>([
      ['read', { text: 'ready', items: ['a', { name: 'b' }], count: 2 }],
      ['empty', null],
    ]),
    ...overrides,
  }) as never;

const literal = (value: unknown): AutomationValueRef => ({
  source: 'literal',
  value,
});

const output = (outputKey: string, stepId = 'read'): AutomationValueRef => ({
  source: 'stepOutput',
  stepId,
  outputKey,
});

const runContext = (key: string): AutomationValueRef => ({
  source: 'runContext',
  key,
});

describe('AutomationConditionService', () => {
  describe('normalizeExpression', () => {
    it('normalizes groups and drops compare for unary operators', () => {
      expect(
        service.normalizeExpression(
          {
            groups: [
              {
                conditions: [
                  {
                    value: { source: 'runContext', key: ' trigger ' },
                    operator: 'equals',
                    compare: { source: 'literal', value: 'manual' },
                  },
                  {
                    value: {
                      source: 'stepOutput',
                      stepId: ' read ',
                      outputKey: ' text ',
                    },
                    operator: 'exists',
                    compare: { source: 'literal', value: 'ignored' },
                  },
                ],
              },
            ],
          },
          'condition',
        ),
      ).toEqual({
        groups: [
          {
            conditions: [
              {
                value: runContext('trigger'),
                operator: 'equals',
                compare: literal('manual'),
              },
              { value: output('text'), operator: 'exists' },
            ],
          },
        ],
      });
    });

    it.each([
      [null, 'condition.groups must be an array.'],
      [{ groups: {} }, 'condition.groups must be an array.'],
      [{ groups: [] }, 'condition.groups must not be empty.'],
      [{ groups: ['x'] }, 'condition.groups[0].conditions must be an array.'],
      [
        { groups: [{ conditions: [] }] },
        'condition.groups[0].conditions must not be empty.',
      ],
      [
        { groups: [{ conditions: ['x'] }] },
        'condition.groups[0].conditions[0] must be an object.',
      ],
      [
        {
          groups: [
            { conditions: [{ value: literal(1), operator: 'between' }] },
          ],
        },
        'condition.groups[0].conditions[0].operator is invalid.',
      ],
      [
        {
          groups: [{ conditions: [{ value: literal(1), operator: 'equals' }] }],
        },
        'condition.groups[0].conditions[0].compare must be an object.',
      ],
    ])('rejects %p', (value, message) => {
      expect(() => service.normalizeExpression(value, 'condition')).toThrow(
        message,
      );
    });
  });

  describe('normalizeValueRef', () => {
    it('keeps literal values as-is', () => {
      expect(
        service.normalizeValueRef(
          { source: 'literal', value: { a: 1 }, extra: true },
          'ref',
        ),
      ).toEqual({ source: 'literal', value: { a: 1 } });
    });

    it.each([
      ['x', 'ref must be an object.'],
      [{ source: 'other' }, 'ref.source is invalid.'],
      [{ source: 'runContext', key: ' ' }, 'ref.key is required.'],
      [{ source: 'stepOutput', outputKey: 'text' }, 'ref.stepId is required.'],
      [
        { source: 'stepOutput', stepId: 'read', outputKey: '' },
        'ref.outputKey is required.',
      ],
    ])('rejects %p', (value, message) => {
      expect(() => service.normalizeValueRef(value, 'ref')).toThrow(message);
    });
  });

  describe('validateValueRef', () => {
    const outputs = new Map([
      [
        'read',
        [{ key: 'text', label: 'Text', type: 'string', description: 'Text' }],
      ],
    ]) as never;

    it('accepts literals and known run-context keys', () => {
      expect(
        service.validateValueRef(literal(1), outputs, 'ref'),
      ).toBeUndefined();
      expect(
        service.validateValueRef(runContext('device.status'), outputs, 'ref'),
      ).toBeUndefined();
    });

    it('keeps a saved workflow with a retired run context key valid', () => {
      const ref = runContext('device.packageName');
      expect(() => service.validateValueRef(ref, outputs, 'ref')).not.toThrow();
      expect(service.resolveValueRef(ref, state())).toBeUndefined();
    });

    it('returns the referenced step output metadata', () => {
      expect(
        service.validateValueRef(output('text'), outputs, 'ref'),
      ).toMatchObject({ key: 'text', type: 'string' });
    });

    it('rejects unknown keys, steps and outputs', () => {
      expect(() =>
        service.validateValueRef(runContext('app.id'), outputs, 'ref'),
      ).toThrow('ref.key "app.id" is unknown.');
      expect(() =>
        service.validateValueRef(output('text', 'later'), outputs, 'ref'),
      ).toThrow('ref.stepId "later" must reference an earlier step.');
      expect(() =>
        service.validateValueRef(output('missing'), outputs, 'ref'),
      ).toThrow('ref.outputKey "missing" is not available on step "read".');
    });

    it('validates value and compare refs across an expression', () => {
      const expression: AutomationConditionExpression = {
        groups: [
          { conditions: [{ value: literal(1), operator: 'exists' }] },
          {
            conditions: [
              {
                value: output('text'),
                operator: 'equals',
                compare: output('nope'),
              },
            ],
          },
        ],
      };
      expect(() =>
        service.validateExpressionReferences(expression, outputs, 'when'),
      ).toThrow('when.groups[1].conditions[0].compare.outputKey "nope"');
    });
  });

  describe('resolveValueRef', () => {
    it('resolves literals and run context for managed devices', () => {
      expect(service.resolveValueRef(literal('x'), state())).toBe('x');
      expect(service.resolveValueRef(runContext('runId'), state())).toBe(
        'run-1',
      );
      expect(
        service.resolveValueRef(runContext('targetDeviceId'), state()),
      ).toBe('device-1');
      expect(service.resolveValueRef(runContext('device.kind'), state())).toBe(
        'managed',
      );
      expect(
        service.resolveValueRef(runContext('device.status'), state()),
      ).toBe('running');
      expect(
        service.resolveValueRef(runContext('device.profileName'), state()),
      ).toBe('work');
    });

    it.each(runContextOutputs.map(({ key }) => key))(
      'has a value on a managed device for the offered key %s',
      (key) => {
        expect(service.resolveValueRef(runContext(key), state())).toEqual(
          expect.any(String),
        );
      },
    );

    it('exposes only id and kind for external devices', () => {
      const external = state({
        target: conditionTarget({
          id: 'phone-1',
          kind: 'external',
          ownerUserId: 'user-1',
          attachmentId: 'attachment-1',
        }),
      });
      expect(service.resolveValueRef(runContext('device.id'), external)).toBe(
        'phone-1',
      );
      expect(service.resolveValueRef(runContext('device.kind'), external)).toBe(
        'external',
      );
      expect(
        service.resolveValueRef(runContext('device.status'), external),
      ).toBeUndefined();
      expect(
        service.resolveValueRef(runContext('device.ownerUserId'), external),
      ).toBeUndefined();
    });

    it('walks step outputs by dotted path, including array indexes', () => {
      expect(service.resolveValueRef(output('text'), state())).toBe('ready');
      expect(service.resolveValueRef(output('items.0'), state())).toBe('a');
      expect(service.resolveValueRef(output('items.1.name'), state())).toBe(
        'b',
      );
    });

    it('returns undefined for missing steps, null outputs and unknown paths', () => {
      expect(
        service.resolveValueRef(output('text', 'unknown'), state()),
      ).toBeUndefined();
      expect(
        service.resolveValueRef(output('text', 'empty'), state()),
      ).toBeUndefined();
      expect(
        service.resolveValueRef(output('items.5.name'), state()),
      ).toBeUndefined();
      expect(
        service.resolveValueRef(output('text.length'), state()),
      ).toBeUndefined();
      expect(
        service.resolveValueRef(output('toString'), state()),
      ).toBeUndefined();
    });
  });

  describe('evaluate', () => {
    const rule = (
      operator: string,
      value: AutomationValueRef,
      compare?: AutomationValueRef,
    ) => ({ value, operator, ...(compare ? { compare } : {}) }) as never;

    it('requires every condition in a group to match', () => {
      expect(
        service.evaluate(
          {
            groups: [
              {
                conditions: [
                  rule('equals', output('text'), literal('ready')),
                  rule('greaterThan', output('count'), literal(5)),
                ],
              },
            ],
          },
          state(),
        ),
      ).toBe(false);
    });

    it('matches when any group matches', () => {
      expect(
        service.evaluate(
          {
            groups: [
              { conditions: [rule('isTrue', literal(false))] },
              {
                conditions: [
                  rule('equals', runContext('trigger'), literal('manual')),
                  rule('lengthEquals', output('items'), literal(2)),
                ],
              },
            ],
          },
          state(),
        ),
      ).toBe(true);
    });

    it('evaluates unary operators without a compare value', () => {
      expect(
        service.evaluate(
          {
            groups: [
              { conditions: [rule('doesNotExist', output('text', 'empty'))] },
            ],
          },
          state(),
        ),
      ).toBe(true);
    });
  });
});
