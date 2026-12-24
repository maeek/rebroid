import type { OperationSpec } from '@rebroid/agent-protocol';
import type { EnginePorts, EngineRef } from '../contracts/engine-ports';
import { engineOperations } from './engine-operations';

/** A method of a port, for code that treats all of them alike. */
export type PortMethod = (...parameters: unknown[]) => Promise<unknown>;

/** Every port method takes its host first: the id itself, or a reference. */
export const hostIdOf = (first: unknown): string =>
  typeof first === 'string' ? first : (first as EngineRef).hostId;

/** An operation's name between Rebroid and an agent. */
export const wireNameOf = (port: string, method: string): string =>
  `engine.${port}.${method}`;

export const portMethodOf = (
  ports: EnginePorts,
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
): EnginePorts =>
  Object.fromEntries(
    Object.entries(engineOperations).map(([port, methods]) => [
      port,
      Object.fromEntries(
        Object.entries(methods).map(([method, spec]) => [
          method,
          build(port, method, spec),
        ]),
      ),
    ]),
  ) as unknown as EnginePorts;
