import { describe, it, expect } from 'vitest';
import { AUTOMATION_API_VERSION } from '@rebroid/core/automation/definition';
import { StoredFormatError } from '../../common/stored-format';
import {
  currentAutomationDefinitionFormat,
  readStoredAutomationDefinition,
} from './stored-automation-definition';

const saved = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    apiVersion: AUTOMATION_API_VERSION,
    kind: 'Workflow',
    metadata: { name: 'Saved' },
    spec: { steps: [{ id: 'wait', uses: 'wait', with: { ms: 1 } }] },
    ...overrides,
  });

describe('readStoredAutomationDefinition', () => {
  it('reads a definition saved in the current format', () => {
    expect(readStoredAutomationDefinition(saved())).toMatchObject({
      apiVersion: AUTOMATION_API_VERSION,
      metadata: { name: 'Saved' },
    });
  });

  it('upgrades a definition saved in format v2', () => {
    const v2 = {
      apiVersion: 'rebroid.io/automation/v2',
      kind: 'AndroidAutomation',
      spec: { steps: [{ uses: 'android.wait', with: { durationMs: 1 } }] },
    };
    expect(readStoredAutomationDefinition(saved(v2))).toEqual({
      apiVersion: 'rebroid.io/automation/v3',
      kind: 'Workflow',
      metadata: { name: 'Saved' },
      spec: {
        inputs: [{ key: 'machine', type: 'android', required: true }],
        steps: [
          { id: 'android-wait-1', uses: 'flow.wait', with: { durationMs: 1 } },
        ],
      },
    });
    expect(() =>
      readStoredAutomationDefinition(saved({ ...v2, kind: 'Workflow' })),
    ).toThrow('is not a Rebroid workflow');
  });

  it.each(['Workflow', 'Later'])(
    'refuses a definition of kind %s from a newer release',
    (kind) => {
      const apiVersion = `rebroid.io/automation/v${currentAutomationDefinitionFormat + 1}`;
      expect(() =>
        readStoredAutomationDefinition(saved({ apiVersion, kind })),
      ).toThrow(/written by a newer Rebroid release/);
    },
  );

  it('refuses documents that are not saved workflows', () => {
    for (const json of [
      saved({ kind: 'Other' }),
      saved({ apiVersion: 'something/v2' }),
      saved({ spec: {} }),
      '[]',
    ]) {
      expect(() => readStoredAutomationDefinition(json)).toThrow(
        StoredFormatError,
      );
    }
  });
});
