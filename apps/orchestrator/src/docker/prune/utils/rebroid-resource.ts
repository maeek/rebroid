import type Dockerode from 'dockerode';
import {
  composeProjectOf,
  factsOfListed,
  protectionOf,
  type RebroidIdentity,
} from '../../utils/protected-container';

const rebroidLabelPrefix = 'com.rebroid.';

export const hasRebroidLabel = (
  labels: Record<string, string> | null | undefined,
) =>
  Object.keys(labels ?? {}).some((label) =>
    label.startsWith(rebroidLabelPrefix),
  );

/** A label of Rebroid, or its Compose project, whose networks and volumes carry no other mark. */
export const isRebroidResource = (
  labels: Record<string, string> | null | undefined,
  rebroid: RebroidIdentity,
) => {
  if (hasRebroidLabel(labels)) return true;
  const project = rebroid.container?.composeProject;
  return (
    Boolean(project) && composeProjectOf({ labels: labels ?? {} }) === project
  );
};

/**
 * `image` is the name the container was created with. The list shows only an id
 * once a newer image took that name. A namespace shared with Rebroid does not
 * make a stopped container Rebroid's.
 */
export const isRebroidContainer = async (
  container: Dockerode.ContainerInfo,
  image: string,
  rebroid: RebroidIdentity,
) =>
  (await protectionOf(
    { ...factsOfListed(container), image, namespaceModes: [] },
    rebroid,
    () => Promise.resolve(null),
  )) !== null;
