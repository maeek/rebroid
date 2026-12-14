import { getErrorMessage } from '../../common/error-message';
import {
  leftoverRestore,
  planRouteSplit,
  restoreChange,
  routeSpec,
  type MainRoute,
  type RouteSplitPlan,
} from './egress-route-split';

export interface RouteChange {
  /**
   * Added first, so their traffic stays in the tunnel. Never replaces a
   * route: one with the same destination and metric makes the change fail.
   */
  add: MainRoute[];
  /** Then removed, each exactly as listed. */
  remove: MainRoute[];
}

export interface SplitAttachSteps {
  readRoutes(): Promise<MainRoute[]>;
  applyRoutes(change: RouteChange): Promise<void>;
  /** `docker network connect` with the fixed address. */
  connect(): Promise<void>;
}

/**
 * The attach without a restart did not work; the tunnel's routes are as they
 * were. The message is Rebroid's own; a Docker or helper error is the cause.
 */
export class EgressRouteSplitError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'EgressRouteSplitError';
  }
}

/**
 * The tunnel's covering routes could not be put back, or (with no `missing`
 * routes) leftovers of an interrupted run did not show which route to put
 * back: traffic may leave outside the tunnel until the container restarts.
 */
export class EgressRouteRestoreError extends Error {
  constructor(
    readonly containerName: string,
    readonly missing: string[],
    options?: ErrorOptions,
  ) {
    super(
      (missing.length
        ? `Rebroid could not put back the tunnel's route${missing.length === 1 ? '' : 's'} ${missing.join(', ')} in ${containerName}, so traffic of containers that share its network may leave outside the tunnel. `
        : `Rebroid found temporary routes of an interrupted attach in ${containerName} and cannot tell which tunnel route they replaced, so it left them as they are; traffic of containers that share its network may leave outside the tunnel. `) +
        `Restart ${containerName} to restore its routes, then use Attach for me again.`,
      options,
    );
    this.name = 'EgressRouteRestoreError';
  }
}

export interface SplitAttachResult {
  /** The covering routes that were split for the attach; empty when none covered the subnet. */
  splitRoutes: string[];
  /** Split routes an interrupted earlier run left, now removed. */
  leftoversRemoved: number;
}

/**
 * Attaches the egress network to a running VPN container without restarting
 * it: replaces the routes that cover the egress subnet by routes for the rest
 * of their ranges, connects the network, then puts the covering routes back
 * and removes the split routes. The routes are always put back, also when the
 * connect fails. Leftovers of an interrupted run are cleaned up first.
 */
export const splitAttach = async (
  steps: SplitAttachSteps,
  input: { containerName: string; networkName: string; egressSubnet: string },
): Promise<SplitAttachResult> => {
  let routes = await steps.readRoutes();
  let leftovers: ReturnType<typeof leftoverRestore>;
  try {
    leftovers = leftoverRestore(routes);
  } catch (error) {
    // Fail closed: putting back a guessed route could leave part of the tunnel's range outside it.
    throw new EgressRouteRestoreError(input.containerName, [], {
      cause: error,
    });
  }
  if (leftovers) {
    try {
      await steps.applyRoutes({
        add: leftovers.restore,
        remove: leftovers.leftovers,
      });
    } catch (error) {
      throw new EgressRouteRestoreError(
        input.containerName,
        leftovers.restore.map(({ dst }) => dst),
        { cause: error },
      );
    }
    routes = await steps.readRoutes();
  }
  let plan: ReturnType<typeof planRouteSplit>;
  try {
    plan = planRouteSplit(routes, input.egressSubnet);
  } catch (error) {
    // The plan's own reasons name only routes and the subnet.
    throw new EgressRouteSplitError(getErrorMessage(error), { cause: error });
  }
  const result: SplitAttachResult = {
    splitRoutes: plan.covering.map(routeSpec),
    leftoversRemoved: leftovers?.leftovers.length ?? 0,
  };

  if (plan.covering.length) {
    try {
      await steps.applyRoutes({ add: plan.split, remove: plan.covering });
    } catch (error) {
      // Some split routes may be in, or a covering route out: put it all back.
      await restore(steps, plan, input.containerName);
      throw new EgressRouteSplitError(
        `Could not adjust ${input.containerName}'s routes.`,
        { cause: error },
      );
    }
  }
  let connectError: unknown = null;
  try {
    await steps.connect();
  } catch (error) {
    connectError = error;
  }
  if (plan.covering.length) await restore(steps, plan, input.containerName);
  if (connectError)
    throw new EgressRouteSplitError(
      `Docker still refused network ${input.networkName}.`,
      { cause: connectError },
    );
  return result;
};

/**
 * Puts the covering routes back exactly as they were and removes this run's
 * split routes, trying twice. Each try reads the table first, so it adds only
 * what is missing and removes only routes this run added.
 */
const restore = async (
  steps: SplitAttachSteps,
  plan: RouteSplitPlan,
  containerName: string,
) => {
  let failure: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const change = restoreChange(await steps.readRoutes(), plan);
      if (change.add.length || change.remove.length)
        await steps.applyRoutes(change);
      return;
    } catch (error) {
      failure = error;
    }
  }
  throw new EgressRouteRestoreError(
    containerName,
    plan.covering.map(({ dst }) => dst),
    { cause: failure },
  );
};
