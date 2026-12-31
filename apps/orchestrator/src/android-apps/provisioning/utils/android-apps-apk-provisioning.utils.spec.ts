import { describe, it, expect } from 'vitest';
import { resolveInstalledPackageName } from './android-apps-apk-provisioning.utils';

describe('android APK provisioning utils', () => {
  it('uses a stable alphabetical package when multiple packages appear', () => {
    expect(
      resolveInstalledPackageName({
        packagesBefore: ['com.before'],
        packagesAfter: ['com.zeta', 'com.before', 'com.alpha'],
        existingPackageName: null,
      }),
    ).toBe('com.alpha');
  });
});
