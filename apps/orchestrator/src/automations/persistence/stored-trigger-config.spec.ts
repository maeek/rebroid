import { describe, it, expect } from 'vitest';
import {
  currentTriggerConfigFormat,
  readStoredTriggerConfig,
  writeStoredTriggerConfig,
} from './stored-trigger-config';

describe('stored trigger configs', () => {
  const config = {
    cronExpression: '0 2 * * *',
    startPolicy: 'start-if-needed',
  };

  it('records the format when saving and drops it when reading', () => {
    const json = writeStoredTriggerConfig(config);

    expect(JSON.parse(json)).toEqual({
      ...config,
      formatVersion: currentTriggerConfigFormat,
    });
    expect(readStoredTriggerConfig(json)).toEqual(config);
  });

  it('reads configs saved before formats were recorded', () => {
    expect(readStoredTriggerConfig(JSON.stringify(config))).toEqual(config);
  });

  it('refuses configs from a newer release', () => {
    expect(() =>
      readStoredTriggerConfig(
        JSON.stringify({
          ...config,
          formatVersion: currentTriggerConfigFormat + 1,
        }),
      ),
    ).toThrow(/newer Rebroid release/);
  });
});
