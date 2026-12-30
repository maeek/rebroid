import type {
  AgentDescription,
  AgentService,
  ServedOperation,
  WireError,
} from "./types";

/** All services of an agent as one. */
export interface MergedServices {
  readonly operations: Readonly<Record<string, ServedOperation>>;
  readonly names: string[];
  readonly description: AgentDescription;
  /** As the service that owns `operation` encodes it. */
  encodeError(error: unknown, operation: string): WireError;
}

/** Throws when two services have an operation of the same name. */
export const mergeServices = (
  services: readonly AgentService[],
): MergedServices => {
  const operations: Record<string, ServedOperation> = {};
  const owners = new Map<string, AgentService>();
  for (const service of services) {
    for (const [name, operation] of Object.entries(service.operations)) {
      const owner = owners.get(name);
      if (owner) {
        throw new Error(
          `The services ${owner.name} and ${service.name} both have the operation ${name}.`,
        );
      }
      owners.set(name, service);
      operations[name] = operation;
    }
  }
  return {
    operations,
    names: services.map(({ name }) => name),
    description: {
      operations: Object.fromEntries(
        Object.entries(operations).map(([name, { revision = 1 }]) => [
          name,
          revision,
        ]),
      ),
    },
    encodeError: (error, operation) => {
      const owner = owners.get(operation);
      if (!owner) throw new Error(`No service has the operation ${operation}.`);
      return owner.encodeError(error, operation);
    },
  };
};
