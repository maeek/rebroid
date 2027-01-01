import type { ConfigService } from '@nestjs/config';
import { resourceLabels } from '@rebroid/engine-adapter/contracts';
import { normalizeImageReference } from '../contracts/image-reference-match';
import type { ManagedRuntimeOwner } from '../contracts/managed-runtimes.port';
import { isRebroidServiceImage } from '../egress/utils/egress-resources';

/** The images of Rebroid's own services, also under a name that the deployment gave them. */
const serviceImageSettings = [
  'app.container.image',
  'app.displaySidecar.image',
  'app.egressAdapter.image',
  'app.gappsPatcher.image',
  'app.hostAgents.image',
  'app.backups.helperImage',
];

const serviceImages = (config: ConfigService) =>
  serviceImageSettings
    .map((key) => config.get<string>(key))
    .filter((image): image is string => Boolean(image))
    .map(normalizeImageReference);

/** Whether a name is that of one of Rebroid's own services. */
export const isServiceImageName = (config: ConfigService, reference: string) =>
  isRebroidServiceImage(reference) ||
  serviceImages(config).includes(normalizeImageReference(reference));

export interface ImageNames {
  id: string;
  labels?: Record<string, string> | null;
  digests?: readonly string[] | null;
  tags?: readonly string[] | null;
}

export const taggedNames = (tags: readonly string[] | null | undefined) =>
  (tags ?? []).filter((tag) => !tag.startsWith('<none>'));

/**
 * A test for the images that Rebroid's services and machines start from, also
 * while none of them has a container, and for those of the containers that are
 * given. Fails when one owner cannot tell, so that nothing is removed by mistake.
 */
export const neededImages = async (
  config: ConfigService,
  owners: readonly ManagedRuntimeOwner[],
  ofContainers: readonly string[],
) => {
  const ofMachines = await Promise.all(
    owners.map(async (owner) => [...((await owner.imagesInUse?.()) ?? [])]),
  );
  const exact = new Set([...ofContainers, ...ofMachines.flat()]);
  const names = new Set([
    ...ofMachines.flat().map(normalizeImageReference),
    ...serviceImages(config),
  ]);
  return ({ id, labels, digests, tags }: ImageNames) =>
    labels?.[resourceLabels.managed] === 'true' ||
    exact.has(id) ||
    Boolean(digests?.some((name) => exact.has(name.replace(/^.*@/, '')))) ||
    taggedNames(tags).some(
      (tag) =>
        names.has(normalizeImageReference(tag)) || isRebroidServiceImage(tag),
    );
};
