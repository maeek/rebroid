import type { OperationSpec } from '@rebroid/agent-protocol';
import type { HostId } from '../contracts/libvirt-host';
import type { LibvirtPorts } from '../libvirt-host';
import { libvirtOperations } from './libvirt-operations';

/** A method of a port, for code that treats all of them alike. */
export type PortMethod = (...parameters: unknown[]) => Promise<unknown>;

/** Every port method takes its host first: the id itself, or an object's reference. */
export const hostIdOf = (first: unknown): HostId =>
  typeof first === 'string' ? first : (first as { hostId: HostId }).hostId;

/** An operation's name between Rebroid and an agent. */
export const wireNameOf = (port: string, method: string): string =>
  `libvirt.${port}.${method}`;

export const portMethodOf = (
  ports: LibvirtPorts,
  port: string,
  method: string,
): PortMethod => {
  const methods = (
    ports as unknown as Record<string, Record<string, PortMethod>>
  )[port];
  return (...parameters) => methods[method](...parameters);
};

/** All ports, with every method made by `build`. */
export const buildPorts = (
  build: (port: string, method: string, spec: OperationSpec) => PortMethod,
): LibvirtPorts =>
  Object.fromEntries(
    Object.entries(libvirtOperations).map(([port, methods]) => [
      port,
      Object.fromEntries(
        Object.entries(methods).map(([method, spec]) => [
          method,
          build(port, method, spec),
        ]),
      ),
    ]),
  ) as unknown as LibvirtPorts;
