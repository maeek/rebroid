import type { DockerContainerAccess } from '@rebroid/core/contracts/docker';
import type { ContainerChangeTarget } from '@rebroid/engine-adapter/contracts';
import { androidKind } from '../../contracts/resource-labels';

/**
 * What an administrator can ask of a container on the Docker pages. `change`
 * is everything that needs a container which Docker alone looks after: restart,
 * pause, rename, edit, copy, update and joining a network.
 */
export type ContainerChange = 'start' | 'stop' | 'remove' | 'detach' | 'change';

/** What the policy reads. It asks only for what the answer depends on. */
export interface ContainerOwnership {
  target: Pick<ContainerChangeTarget, 'kind' | 'refusal'>;
  /** Whether the machine the container belongs to still exists. */
  hasMachine(): Promise<boolean>;
  /** Null when Rebroid cannot tell which containers are its own. */
  access(): Promise<Pick<DockerContainerAccess, 'ownService'> | null>;
}

const ownServiceRefusals: Record<Exclude<ContainerChange, 'start'>, string> = {
  stop: "This is one of Rebroid's own services, so it cannot be stopped here. Use the deployment's Compose file instead.",
  remove:
    "This is one of Rebroid's own services, so it cannot be removed here. Use the deployment's Compose file instead.",
  detach:
    "This is one of Rebroid's own service containers, and detaching it would break Rebroid. Change its networks in the deployment's Compose file instead.",
  change: 'This container is part of Rebroid, so it cannot be changed here.',
};

const androidRefusals: Partial<Record<ContainerChange, string>> = {
  start:
    'Start device containers from their device so startup checks and policy apply.',
  change: 'This container belongs to a device. Change the device instead.',
};

/** Of a container with Rebroid's labels whose machine is gone, or that never had one. */
const leftoverRefusals: Partial<Record<ContainerChange, string>> = {
  start: 'Rebroid manages this container, so it cannot be started here.',
  change: ownServiceRefusals.change,
};

/**
 * Why a container may not be changed this way, or null when it may. The one
 * place that decides it for the Docker pages:
 *
 * - A machine's container changes through the machine. A device takes part in
 *   the stop and the removal of its own.
 * - What a machine or a helper of Rebroid left behind can still be stopped and
 *   removed.
 * - Rebroid's own services can only be started, which repairs an installation.
 */
export const containerChangeRefusal = async (
  change: ContainerChange,
  { target, hasMachine, access }: ContainerOwnership,
): Promise<string | null> => {
  if (target.refusal !== null) return target.refusal;
  if (target.kind === androidKind) return androidRefusals[change] ?? null;
  if (target.kind !== null) {
    if (await hasMachine())
      return 'This container belongs to a machine in Rebroid. Start, stop or remove the machine instead.';
    return leftoverRefusals[change] ?? null;
  }
  if (change === 'start') return null;
  const known = await access();
  if (!known)
    return 'Rebroid cannot tell which containers are its own, so it changes none.';
  return known.ownService ? ownServiceRefusals[change] : null;
};
