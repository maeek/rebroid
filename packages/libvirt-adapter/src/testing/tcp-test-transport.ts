import { createConnection } from 'node:net';
import {
  connect,
  type ConnectOptions,
  type LibvirtClient,
} from '@rebroid/libvirt-rpc';
import type { VersionPolicy } from '../connection/host-info';
import { MINIMUM_LIBVIRT_VERSION } from '../connection/host-info';
import type { HostTransport } from '../connection/host-transport';

/**
 * TEST ONLY. Reaches a libvirtd that listens on unauthenticated TCP, such as
 * the containerised daemon of the integration script. No configuration,
 * environment variable or host record selects it: the adapter opens only the
 * local socket unless a test passes a transport, and `testing/` is left out
 * of the production build. Never offer it to operators: TCP carries libvirt
 * without authentication or encryption.
 *
 * It opens `test:///default` by default. The test driver reports its own
 * version as the hypervisor version, so the hypervisor floor is off unless
 * the test passes a policy.
 */
export class TcpTestTransport implements HostTransport {
  readonly versionPolicy: VersionPolicy;

  constructor(
    private readonly address: { host: string; port: number },
    readonly uri = 'test:///default',
    versionPolicy: VersionPolicy = {
      libvirt: MINIMUM_LIBVIRT_VERSION,
      hypervisor: null,
    },
  ) {
    this.versionPolicy = versionPolicy;
  }

  async open(
    options: ConnectOptions,
    signal: AbortSignal,
  ): Promise<LibvirtClient> {
    const socket = createConnection(this.address);
    const onAbort = () => socket.destroy();
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', () => {
          socket.off('error', reject);
          resolve();
        });
        socket.once('error', reject);
      });
      return await connect(socket, { ...options, signal });
    } catch (error) {
      socket.destroy();
      throw error;
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  }
}
