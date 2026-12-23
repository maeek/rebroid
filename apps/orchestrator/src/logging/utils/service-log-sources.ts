import { serviceNames } from '@rebroid/core/capabilities/index';
import type { PlatformContainer } from '../../docker/docker.types';

/**
 * The containers Rebroid's services write their logs in: `rebroid` holds the orchestrator, the web
 * console and the HTTPS entry point; the others hold one service each.
 */
export const serviceLogComponents = ['rebroid', ...serviceNames] as const;

export type ServiceLogComponent = (typeof serviceLogComponents)[number];

export type ServiceLogSource = {
  component: ServiceLogComponent;
  containerId: string;
  containerName: string;
  state: string;
};

const composeProjectLabel = 'com.docker.compose.project';
const composeServiceLabel = 'com.docker.compose.service';
/** Rebroid starts the egress adapters itself, so they are found by name instead. */
const composeComponents = new Set<string>(
  serviceNames.filter((service) => service !== 'egress-adapter'),
);

/** Gateways beyond this many add little to a troubleshooting view and slow every read. */
export const maxEgressAdapterSources = 8;

const source = (
  component: ServiceLogComponent,
  container: PlatformContainer,
): ServiceLogSource => ({
  component,
  containerId: container.id,
  containerName: container.names[0] ?? container.shortId,
  state: container.state,
});

/**
 * Finds the service containers next to the orchestrator's own: the Compose services of its
 * project, and the egress adapters it runs. Nothing else on the engine is read.
 */
export const resolveServiceLogSources = (
  containers: PlatformContainer[],
  {
    ownHostname,
    egressAdapterNames,
  }: { ownHostname: string; egressAdapterNames: readonly string[] },
): ServiceLogSource[] => {
  const own = containers.find(
    (container) =>
      container.id.startsWith(ownHostname) ||
      container.names.includes(ownHostname),
  );
  const project = own?.labels[composeProjectLabel];
  const sources: ServiceLogSource[] = own ? [source('rebroid', own)] : [];
  if (project) {
    for (const container of containers) {
      const service = container.labels[composeServiceLabel];
      if (
        container !== own &&
        container.labels[composeProjectLabel] === project &&
        service &&
        composeComponents.has(service)
      ) {
        sources.push(source(service as ServiceLogComponent, container));
      }
    }
  }
  const adapterNames = new Set(egressAdapterNames);
  const adapters = containers.filter((container) =>
    container.names.some((name) => adapterNames.has(name)),
  );
  for (const adapter of adapters.slice(0, maxEgressAdapterSources)) {
    sources.push(source('egress-adapter', adapter));
  }
  return sources;
};
