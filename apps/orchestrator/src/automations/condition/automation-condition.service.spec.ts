import { describe, it, expect } from 'vitest';
import type {
  AutomationConditionExpression,
  AutomationValueRef,
} from '@rebroid/core/automation/definition';
import type {
  AndroidAutomationApplication,
  ManagedAutomationApplication,
} from '../../android-apps/contracts/android-apps-automation.port';
import { AndroidApplicationStatus } from '../../android-apps/contracts/android-application-status';
import { ApplicationProfileMode } from '../../android-apps/contracts/application-profile-mode';
import { deviceConditionValues } from '../../android-apps/workflows/android-workflow-target';
import { AutomationConditionService } from './automation-condition.service';
import {
  checkExpressionRefs,
  checkValueRef,
  normalizeValueRef,
  type ValueScope,
} from './value-refs';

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
    inputs: { title: 'Nightly' },
    runValues: {
      startedAt: new Date(2027, 0, 5, 3, 7),
      target: { kind: 'device', id: 'device-1' },
    },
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
      expect(() => normalizeValueRef(value, 'ref')).toThrow(message);
    });
  });

  describe('checkValueRef', () => {
    const text = {
      key: 'text',
      label: 'Text',
      type: 'string',
      description: 'Text',
    } as const;
    const scope: ValueScope = {
      outputs: new Map([['read', [text]]]),
      inputs: [
        { key: 'machine', type: 'android', required: true },
        { key: 'title', type: 'text' },
        { key: 'password', type: 'secret' },
      ],
      machineType: 'android',
    };
    const check = (ref: AutomationValueRef, changed?: Partial<ValueScope>) =>
      checkValueRef(ref, { ...scope, ...changed }, 'ref');

    it('rejects unknown keys, steps and outputs', () => {
      expect(() => check(runContext('app.id'))).toThrow(
        'ref.key "app.id" is unknown.',
      );
      expect(() => check(output('text', 'later'))).toThrow(
        'ref.stepId "later" must reference an earlier step.',
      );
      expect(() => check(output('missing'))).toThrow(
        'ref.outputKey "missing" is not available on step "read".',
      );
    });

    it('knows values of the machine and of the end only where there are any', () => {
      const withoutMachine = { machineType: null };
      expect(check(runContext('run.date'), withoutMachine)?.type).toBe(
        'string',
      );
      expect(() => check(runContext('target.name'), withoutMachine)).toThrow(
        'ref.key "target.name" is about the machine of the run, and there is none here.',
      );
      expect(() => check(runContext('run.failed'))).toThrow(
        'ref.key "run.failed" is only known in the steps that always run at the end.',
      );
      expect(check(runContext('run.failed'), { atEnd: true })?.type).toBe(
        'boolean',
      );
    });

    it('reads a text input and never a secret or the machine', () => {
      const input = (key: string): AutomationValueRef => ({
        source: 'input',
        key,
      });
      expect(check(input('title'))?.type).toBe('string');
      expect(() => check(input('password'))).toThrow('is a secret');
      expect(() => check(input('machine'))).toThrow(
        'Use target.name or target.id instead.',
      );
      expect(() => check(input('other'))).toThrow('is not an input');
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
      expect(() => checkExpressionRefs(expression, scope, 'when')).toThrow(
        'when.groups[1].conditions[0].compare.outputKey "nope"',
      );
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

    it('resolves inputs, the day of the run and the machine itself', () => {
      const read = (key: string) =>
        service.resolveValueRef(runContext(key), state());
      expect(
        service.resolveValueRef({ source: 'input', key: 'title' }, state()),
      ).toBe('Nightly');
      expect(read('run.date')).toBe('2027-01-05');
      expect(read('run.time')).toBe('03:07');
      expect(read('run.outcome')).toBeUndefined();
      expect(read('target')).toEqual({ kind: 'device', id: 'device-1' });
    });

    it('says how the run went although its machine is gone', () => {
      const ended = state({
        target: {
          conditionValues: () => {
            throw new Error('was not found');
          },
        },
        runValues: {
          startedAt: new Date(),
          target: null,
          ending: {
            outcome: 'failed',
            error: 'No space',
            leftBehind: ['nightly-1', 'nightly-2'],
          },
        },
      });
      const read = (key: string) =>
        service.resolveValueRef(runContext(key), ended);
      expect(read('run.failed')).toBe(true);
      expect(read('run.error')).toBe('No space');
      expect(read('run.leftBehind')).toBe('nightly-1, nightly-2');
    });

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
