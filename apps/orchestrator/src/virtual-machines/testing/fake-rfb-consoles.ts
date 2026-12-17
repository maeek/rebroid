import {
  createFakeRfbServer,
  type FakeRfbServer,
  type FakeRfbServerOptions,
} from '@rebroid/rfb/testing';
import type { MachineRef } from '../../libvirt/contracts/libvirt-host';
import type { FakeConsoleConfig } from '../../libvirt/testing/fake-console';
import type { InMemoryLibvirt } from '../../libvirt/testing/in-memory-libvirt';

const keyOf = (ref: MachineRef) => `${ref.hostId}/${ref.uuid}`;

/**
 * Serves a fake RFB server (from `@rebroid/rfb/testing`) behind every
 * `openVnc` of `fake`, one server per machine. A server is created on first
 * use, with the VNC password the machine's console has, unless a test made it
 * earlier with `serverOf(ref, options)`.
 */
export const useFakeRfbServers = (fake: InMemoryLibvirt) => {
  const servers = new Map<string, FakeRfbServer>();
  const serverOf = (
    ref: MachineRef,
    options: FakeRfbServerOptions = {},
  ): FakeRfbServer => {
    const key = keyOf(ref);
    let server = servers.get(key);
    if (!server) {
      server = createFakeRfbServer(options);
      servers.set(key, server);
    }
    return server;
  };
  fake.useVncEndpoints(({ ref, password }) =>
    serverOf(ref, password === null ? {} : { password }).connect(),
  );
  return {
    serverOf,
    /** Ends every connection of every server. */
    closeAll: () => {
      for (const server of servers.values()) server.close();
    },
  };
};

/**
 * Sets a machine's console up so its VNC is `ready`: on a Unix socket,
 * shared, with a tablet and a connected guest agent. A running machine takes
 * the live console too (as if it had restarted).
 */
export const makeConsoleReady = (
  fake: InMemoryLibvirt,
  ref: MachineRef,
  patch: Partial<FakeConsoleConfig> = {},
) => {
  const config: Partial<FakeConsoleConfig> = {
    vnc: 'socket',
    tablet: true,
    clipboard: 'agent-connected',
    ...patch,
  };
  fake.configureConsole(ref.hostId, ref.uuid, config);
  fake.changeLiveConsole(ref.hostId, ref.uuid, config);
};
