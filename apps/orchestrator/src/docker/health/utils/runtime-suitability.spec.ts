import { describe, it, expect } from 'vitest';
import {
  adbAppRuleWarning,
  assessRuntimeSuitability,
} from './runtime-suitability';

const linuxHost = { OSType: 'linux', OperatingSystem: 'Ubuntu 24.04' };

describe('assessRuntimeSuitability', () => {
  it.each([
    [null, true, 'Container runtime is suitable', null],
    [true, true, 'Container runtime is suitable', 'full'],
    [false, false, adbAppRuleWarning, 'ADB port only'],
  ] as const)(
    'reports privileged ADB protection observed as %s',
    (adbAppRule, ok, message, protection) => {
      const health = assessRuntimeSuitability(linuxHost, { adbAppRule });
      expect(health).toMatchObject({
        ok,
        status: ok ? 'healthy' : 'unhealthy',
        message: expect.stringContaining(message),
        details: expect.objectContaining({
          privilegedAdbProtection: protection,
        }),
      });
    },
  );

  it('reports a blocking host issue ahead of reduced ADB protection', () => {
    expect(
      assessRuntimeSuitability(
        { ...linuxHost, Rootless: true },
        { adbAppRule: false },
      ).message,
    ).toContain('rootless');
  });
});
