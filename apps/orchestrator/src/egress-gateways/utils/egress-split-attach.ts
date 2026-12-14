import { dockerErrorDetail } from './egress-error-detail';
import {
  leftoverRestore,
  planRouteSplit,
  routeSpec,
  type MainRoute,
} from './egress-route-split';

export interface RouteChange {
  /** Added first, so their traffic stays in the tunnel. */
  add: MainRoute[];
  remove: MainRoute[];
  /** Then removes every split route, left over or not. */
  flushSplitRoutes: boolean;
}

export interface SplitAttachSteps {
  readRoutes(): Promise<MainRoute[]>;
  applyRoutes(change: RouteChange): Promise<void>;
  /** `docker network connect` with the fixed address. */
  connect(): Promise<void>;
}

/** The attach without a restart did not work; the tunnel's routes are as they were. */
export class EgressRouteSplitError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'EgressRouteSplitError';
  }
}

/** The tunnel's covering routes could not be put back: traffic may leave outside the tunnel. */
export class EgressRouteRestoreError extends Error {
  constructor(
    readonly containerName: string,
    readonly missing: string[],
    options?: ErrorOptions,
  ) {
    super(
      `Rebroid could not put back the tunnel's route${missing.length === 1 ? '' : 's'} ${missing.join(', ')} in ${containerName}, so traffic of containers that share its network may leave outside the tunnel. ` +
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
  const leftovers = leftoverRestore(routes, input.egressSubnet);
  if (leftovers) {
    try {
      await steps.applyRoutes({
        add: leftovers.restore,
        remove: [],
        flushSplitRoutes: true,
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
    throw new EgressRouteSplitError(dockerErrorDetail(error), { cause: error });
  }
  const result: SplitAttachResult = {
    splitRoutes: plan.covering.map(routeSpec),
    leftoversRemoved: leftovers?.leftovers.length ?? 0,
  };

  if (plan.covering.length) {
    try {
      await steps.applyRoutes({
        add: plan.split,
        remove: plan.covering,
        flushSplitRoutes: false,
      });
    } catch (error) {
      // Some split routes may be in, or a covering route out: put it all back.
      await restore(steps, plan.covering, input.containerName);
      throw new EgressRouteSplitError(
        `Could not adjust ${input.containerName}'s routes: ${dockerErrorDetail(error)}`,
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
  if (plan.covering.length)
    await restore(steps, plan.covering, input.containerName);
  if (connectError)
    throw new EgressRouteSplitError(
      `Docker still refused network ${input.networkName}: ${dockerErrorDetail(connectError)}`,
      { cause: connectError },
    );
  return result;
};

/** Puts the covering routes back exactly as they were, trying twice. */
const restore = async (
  steps: SplitAttachSteps,
  covering: MainRoute[],
  containerName: string,
) => {
  let failure: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await steps.applyRoutes({
        add: covering,
        remove: [],
        flushSplitRoutes: true,
      });
      return;
    } catch (error) {
      failure = error;
    }
  }
  throw new EgressRouteRestoreError(
    containerName,
    covering.map(({ dst }) => dst),
    { cause: failure },
  );
};
