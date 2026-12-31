import { describe, it, expect } from 'vitest';
import { readConsoleFixture } from '../testing/read-fixture';
import { deriveConsoleInfo, type ConsoleHostFacts } from './console-info';
import { isUnderDirs } from './console-sockets';
import { readConsoleXml } from './console-xml';

const ref = { hostId: 'local', uuid: '5d1c6f2a-7b3e-4c88-9a41-0e2f6b7d8c19' };
const reaches = (path: string) => isUnderDirs(path, ['/var/lib/libvirt/qemu']);

const facts: ConsoleHostFacts = {
  libvirtVersion: '12.10.0',
  qemuVersion: '9.2.0',
};

const infoOf = (
  live: string,
  options: {
    inactive?: string;
    domainId?: number | null;
    host?: Partial<ConsoleHostFacts>;
  } = {},
) =>
  deriveConsoleInfo({
    ref,
    domainId: options.domainId === undefined ? 3 : options.domainId,
    live: readConsoleXml(readConsoleFixture(live)),
    inactive: options.inactive
      ? readConsoleXml(readConsoleFixture(options.inactive))
      : null,
    host: { ...facts, ...options.host },
    reaches,
  });

describe('deriveConsoleInfo', () => {
  it('is ready without a path for a shut off machine that is set up', () => {
    expect(infoOf('vnc-socket-inactive.xml', { domainId: null })).toMatchObject(
      {
        runId: null,
        vnc: { state: 'ready', socket: { path: null } },
      },
    );
  });

  describe('clipboard', () => {
    it('is taken by a spicevmc channel', () => {
      expect(infoOf('spicevmc.xml').clipboard).toEqual({
        state: 'unavailable',
        reason: 'spice-agent-channel',
      });
    });

    it.each([
      [{ libvirtVersion: '8.3.0' }],
      [{ libvirtVersion: '8.0.0' }],
      [{ qemuVersion: '6.0.2' }],
      [{ qemuVersion: '5.2.0' }],
    ])('is host-too-old for %j', (host) => {
      expect(infoOf('vnc-password.xml', { host }).clipboard).toEqual({
        state: 'unavailable',
        reason: 'host-too-old',
      });
    });
  });
});
