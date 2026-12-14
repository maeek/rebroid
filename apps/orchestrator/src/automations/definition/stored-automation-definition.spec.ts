import { AUTOMATION_API_VERSION } from '@rebroid/core/automation/definition';
import { StoredFormatError } from '../../common/stored-format';
import {
  automationDefinitionFormat,
  currentAutomationDefinitionFormat,
  readStoredAutomationDefinition,
} from './stored-automation-definition';

const saved = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    apiVersion: AUTOMATION_API_VERSION,
    kind: 'AndroidAutomation',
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

  it('refuses a definition from a newer release', () => {
    const newer = `rebroid.io/automation/v${currentAutomationDefinitionFormat + 1}`;
    expect(() =>
      readStoredAutomationDefinition(saved({ apiVersion: newer })),
    ).toThrow(/written by a newer Rebroid release/);
  });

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

  it('numbers formats by their apiVersion', () => {
    expect(automationDefinitionFormat('rebroid.io/automation/v12')).toBe(12);
    expect(automationDefinitionFormat('rebroid.io/automation/latest')).toBe(
      null,
    );
  });
});
