import { describe, it, expect } from 'vitest';
import { assertContainerArgsAccess } from './application-container-args-access';

const defaults =
  'androidboot.use_memfd=true ro.secure=0 ro.debuggable=1 androidboot.redroid_fps=60';

describe('assertContainerArgsAccess', () => {
  const member = { administrator: false, privileged: true };

  it('keeps arguments the device already has', () => {
    const current = `${defaults} androidboot.redroid_gpu_mode=host ro.custom=1`;
    expect(() =>
      assertContainerArgsAccess(`${current} androidboot.redroid_dpi=320`, {
        ...member,
        current,
      }),
    ).not.toThrow();
  });
});
