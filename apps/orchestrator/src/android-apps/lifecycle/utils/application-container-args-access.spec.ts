import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { assertContainerArgsAccess } from './application-container-args-access';

const defaults =
  'androidboot.use_memfd=true ro.secure=0 ro.debuggable=1 androidboot.redroid_fps=60';

describe('assertContainerArgsAccess', () => {
  const member = { administrator: false, privileged: true };

  it('lets non-admins keep the defaults and change display settings on a privileged device', () => {
    expect(() =>
      assertContainerArgsAccess(
        `${defaults} androidboot.redroid_width=1440 androidboot.redroid_height=3200 androidboot.redroid_dpi=560`,
        member,
      ),
    ).not.toThrow();
  });

  it.each([
    'service.adb.listen_addrs=tcp:5555,tcp:6000',
    'persist.adb.tcp.port=6000',
    'ro.secure=1',
    'androidboot.redroid_width=1080;reboot',
    'androidboot.redroid_dpi=0',
    'sleep',
  ])('rejects %s from non-admins on a privileged device', (arg) => {
    expect(() =>
      assertContainerArgsAccess(`${defaults} ${arg}`, member),
    ).toThrow(ForbiddenException);
  });

  it('keeps arguments the device already has', () => {
    const current = `${defaults} androidboot.redroid_gpu_mode=host ro.custom=1`;
    expect(() =>
      assertContainerArgsAccess(`${current} androidboot.redroid_dpi=320`, {
        ...member,
        current,
      }),
    ).not.toThrow();
  });

  it('allows any arguments for administrators and on unprivileged devices', () => {
    const args = 'service.adb.listen_addrs=tcp:6000';
    expect(() =>
      assertContainerArgsAccess(args, { ...member, administrator: true }),
    ).not.toThrow();
    expect(() =>
      assertContainerArgsAccess(args, { ...member, privileged: false }),
    ).not.toThrow();
  });
});
