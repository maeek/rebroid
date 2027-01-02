import type { ConfigService } from '@nestjs/config';
import type { PlatformContainer } from '@rebroid/engine-adapter/contracts';
import { isRebroidServiceImage } from '../egress/utils/egress-resources';
import { composeProjectOf, type RebroidIdentity } from './protected-container';

/** On another host there is no container of this orchestrator. Labels and images tell the rest. */
export const rebroidElsewhere = (config: ConfigService): RebroidIdentity => ({
  container: null,
  displaySidecar: {
    name: config.getOrThrow<string>('app.displaySidecar.containerName'),
  },
});

/** The Compose projects that one of Rebroid's services is in, as an agent's on another host. */
export const rebroidProjectsOf = (
  containers: readonly Pick<PlatformContainer, 'image' | 'labels'>[],
): ReadonlySet<string> =>
  new Set(
    containers
      .filter(({ image }) => isRebroidServiceImage(image))
      .map(composeProjectOf)
      .filter((project) => project !== null),
  );
