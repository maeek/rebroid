/**
 * Route arithmetic for attaching the egress network to a running VPN container
 * without restarting it. Docker refuses to give the container an address that
 * a main-table route other than the default covers, such as OpenVPN's
 * `redirect-gateway def1` routes 0.0.0.0/1 and 128.0.0.0/1. For a moment
 * Rebroid replaces each covering route by routes for the rest of its range
 * (its complement minus the egress subnet), attaches the network, and puts
 * the covering routes back. The replacement routes carry a protocol number of
 * their own, so a later run finds and removes any left behind. A replacement
 * route never takes the place of a route that is already there: Docker gives
 * networks adjacent subnets, so one of them can equal the VPN's own Compose
 * network route, which must stay as it is.
 */

/** `proto` of the temporary split routes; no routing daemon uses it. */
export const EGRESS_SPLIT_ROUTE_PROTO = 211;

/** Route types other than unicast that `ip route` can add back as they were. */
const routeTypes = ['blackhole', 'unreachable', 'prohibit', 'throw'] as const;
type MainRouteType = (typeof routeTypes)[number];

/** One IPv4 main-table route as `ip -4 -j route show table main` reports it. */
export interface MainRoute {
  /** Absent for a unicast route. */
  type?: MainRouteType;
  /** CIDR; a host route is `/32`. */
  dst: string;
  gateway?: string;
  dev?: string;
  protocol?: string;
  scope?: string;
  metric?: number;
  prefsrc?: string;
  /** The next hop is on the link even though no route says so. */
  onlink?: boolean;
  /**
   * Attributes `routeSpec` cannot reproduce, such as multipath next hops,
   * `mtu` and other route metrics, or a value that is not a plain token.
   * Such a route is never taken out, because it could not be put back exactly.
   */
  unsupported?: string[];
}

interface Cidr {
  /** Network address as an unsigned 32-bit number. */
  address: number;
  length: number;
}

const ipv4Pattern = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
/** Interface names, protocol and scope names: what `ip route` may be given. */
const tokenPattern = /^[A-Za-z0-9_.:@-]{1,32}$/;

const parseIpv4 = (value: string) => {
  const match = ipv4Pattern.exec(value);
  if (!match) throw new Error(`${value} is not an IPv4 address.`);
  const octets = match.slice(1).map(Number);
  if (octets.some((octet) => octet > 255))
    throw new Error(`${value} is not an IPv4 address.`);
  return (
    ((octets[0] << 24) >>> 0) + (octets[1] << 16) + (octets[2] << 8) + octets[3]
  );
};

const formatIpv4 = (value: number) =>
  [24, 16, 8, 0].map((shift) => (value >>> shift) & 255).join('.');

const mask = (length: number) =>
  length === 0 ? 0 : (0xffffffff << (32 - length)) >>> 0;

/** Parses `a.b.c.d/n` or a bare address as `/32`, normalised to its network address. */
export const parseCidr = (value: string): Cidr => {
  const [address, lengthText, extra] = value.split('/');
  if (extra !== undefined) throw new Error(`${value} is not an IPv4 CIDR.`);
  const length = lengthText === undefined ? 32 : Number(lengthText);
  if (
    !Number.isInteger(length) ||
    length < 0 ||
    length > 32 ||
    lengthText === ''
  )
    throw new Error(`${value} is not an IPv4 CIDR.`);
  return { address: (parseIpv4(address) & mask(length)) >>> 0, length };
};

const formatCidr = ({ address, length }: Cidr) =>
  `${formatIpv4(address)}/${length}`;

/** Whether `outer` contains all of `inner`. */
export const cidrContains = (outer: string, inner: string) => {
  const a = parseCidr(outer);
  const b = parseCidr(inner);
  return (
    a.length <= b.length && (b.address & mask(a.length)) >>> 0 === a.address
  );
};

/**
 * `outer` minus `inner`, as the fewest CIDRs: one sibling for each bit
 * between the two prefix lengths. Empty when they are equal; throws when
 * `outer` does not contain `inner`.
 */
export const cidrComplement = (outer: string, inner: string): string[] => {
  if (!cidrContains(outer, inner))
    throw new Error(`${outer} does not contain ${inner}.`);
  const a = parseCidr(outer);
  const b = parseCidr(inner);
  const result: string[] = [];
  for (let length = a.length + 1; length <= b.length; length += 1) {
    // The half at this length that does not hold `inner`.
    const bit = 2 ** (32 - length);
    const sibling = (((b.address & mask(length)) >>> 0) ^ bit) >>> 0;
    result.push(formatCidr({ address: sibling, length }));
  }
  return result;
};

/** Keys `parseMainRoutes` reads; any other key makes the route unsupported. */
const routeKeys = new Set([
  'type',
  'dst',
  'gateway',
  'dev',
  'protocol',
  'scope',
  'metric',
  'prefsrc',
  'flags',
]);
/** Flags that report the link's state; `ip route add` neither takes nor needs them. */
const stateFlags = new Set(['linkdown', 'dead']);
const attributeName = (key: string) =>
  /^[a-z_]{1,24}$/.test(key) ? key : 'other';

/**
 * Reads `ip -4 -j route show table main` output. Skips entries without an
 * IPv4 destination and the default route; keeps every other route, marking
 * what it cannot reproduce in `unsupported`.
 */
export const parseMainRoutes = (output: string): MainRoute[] => {
  let value: unknown;
  try {
    value = JSON.parse(output.trim() || '[]');
  } catch {
    throw new Error('The route helper printed an unreadable route table.');
  }
  if (!Array.isArray(value))
    throw new Error('The route helper printed an unreadable route table.');
  return value.flatMap((entry): MainRoute[] => {
    if (!entry || typeof entry !== 'object') return [];
    const record = entry as Record<string, unknown>;
    if (typeof record.dst !== 'string' || record.dst === 'default') return [];
    let dst: string;
    try {
      dst = formatCidr(parseCidr(record.dst));
    } catch {
      return [];
    }
    const unsupported = new Set(
      Object.keys(record)
        .filter((key) => !routeKeys.has(key))
        .map(attributeName),
    );
    const text = (key: string, pattern = tokenPattern) => {
      const field = record[key];
      if (field === undefined) return undefined;
      if (typeof field === 'string' && pattern.test(field)) return field;
      unsupported.add(key);
      return undefined;
    };
    const route: MainRoute = { dst };
    const type = text('type');
    if (type && (routeTypes as readonly string[]).includes(type))
      route.type = type as MainRouteType;
    else if (type && type !== 'unicast') unsupported.add('type');
    const gateway = text('gateway', ipv4Pattern);
    if (gateway) route.gateway = gateway;
    const dev = text('dev');
    if (dev) route.dev = dev;
    const protocol =
      typeof record.protocol === 'number' && Number.isInteger(record.protocol)
        ? String(record.protocol)
        : text('protocol');
    if (protocol) route.protocol = protocol;
    const scope = text('scope');
    if (scope) route.scope = scope;
    if (record.metric !== undefined) {
      if (typeof record.metric === 'number' && Number.isInteger(record.metric))
        route.metric = record.metric;
      else unsupported.add('metric');
    }
    const prefsrc = text('prefsrc', ipv4Pattern);
    if (prefsrc) route.prefsrc = prefsrc;
    if (record.flags !== undefined) {
      const flags = Array.isArray(record.flags) ? record.flags : [null];
      for (const flag of flags) {
        if (flag === 'onlink') route.onlink = true;
        else if (typeof flag !== 'string' || !stateFlags.has(flag))
          unsupported.add('flags');
      }
    }
    if (unsupported.size) route.unsupported = [...unsupported].sort();
    return [route];
  });
};

/** The route as `ip route` arguments, the same way it was listed. */
export const routeSpec = (route: MainRoute): string => {
  const parts = route.type ? [route.type, route.dst] : [route.dst];
  if (route.gateway) parts.push('via', route.gateway);
  if (route.dev) parts.push('dev', route.dev);
  if (route.protocol) parts.push('proto', route.protocol);
  if (route.scope) parts.push('scope', route.scope);
  if (route.metric !== undefined) parts.push('metric', String(route.metric));
  if (route.prefsrc) parts.push('src', route.prefsrc);
  if (route.onlink) parts.push('onlink');
  return parts.join(' ');
};

/** The covering route's next hop for a route over another range of it. */
const sameHop = (route: MainRoute): Omit<MainRoute, 'dst' | 'protocol'> => ({
  ...(route.type ? { type: route.type } : {}),
  ...(route.gateway ? { gateway: route.gateway } : {}),
  ...(route.dev ? { dev: route.dev } : {}),
  ...(route.scope ? { scope: route.scope } : {}),
  ...(route.metric !== undefined ? { metric: route.metric } : {}),
  ...(route.prefsrc ? { prefsrc: route.prefsrc } : {}),
  ...(route.onlink ? { onlink: true } : {}),
});

const isSplitRoute = (route: MainRoute) =>
  route.protocol === String(EGRESS_SPLIT_ROUTE_PROTO);

/** Same type, next hop, device, metric and the rest: routes that only differ by destination. */
const hopKey = (route: MainRoute) => JSON.stringify(sameHop(route));

export interface RouteSplitPlan {
  /** Routes that cover the egress subnet, exactly as listed: removed for a moment, then put back. */
  covering: MainRoute[];
  /**
   * Their ranges without the egress subnet, with the same next hop: added
   * first. A range that already has a route of its own is left out, since
   * that route, more specific than the covering one, carries its traffic.
   */
  split: MainRoute[];
}

/**
 * The covering routes to take out for a moment and the split routes that
 * keep the rest of their ranges in the tunnel meanwhile. Split routes a
 * previous run left are ignored here; see `leftoverRestore`. Throws when one
 * covering route sits inside another, which a split cannot keep apart.
 */
export const planRouteSplit = (
  routes: readonly MainRoute[],
  egressSubnet: string,
): RouteSplitPlan => {
  const covering = routes.filter(
    (route) => !isSplitRoute(route) && cidrContains(route.dst, egressSubnet),
  );
  const nested = covering.find((route) =>
    covering.some(
      (other) => other !== route && cidrContains(other.dst, route.dst),
    ),
  );
  if (nested)
    throw new Error(
      `More than one route covers ${egressSubnet}, including ${nested.dst}; Rebroid cannot attach the network without a restart.`,
    );
  const opaque = covering.find((route) => route.unsupported?.length);
  if (opaque)
    throw new Error(
      `The tunnel's route ${opaque.dst} has settings Rebroid cannot put back exactly (${opaque.unsupported!.join(', ')}); Rebroid cannot attach the network without a restart.`,
    );
  const taken = new Set(
    routes.filter((route) => !isSplitRoute(route)).map(({ dst }) => dst),
  );
  const split = covering.flatMap((route) => {
    const pieces = cidrComplement(route.dst, egressSubnet);
    // The first split route is what tells a later run which route to put back.
    if (pieces.length && taken.has(pieces[0]))
      throw new Error(
        `Route ${pieces[0]} next to the tunnel's route ${route.dst} has a route of its own; Rebroid cannot attach the network without a restart.`,
      );
    return pieces
      .filter((dst) => !taken.has(dst))
      .map((dst): MainRoute => ({
        ...sameHop(route),
        dst,
        protocol: String(EGRESS_SPLIT_ROUTE_PROTO),
      }));
  });
  return { covering, split };
};

/** Same destination and metric: the kernel keeps one such route per table. */
export const sameRouteSlot = (left: MainRoute, right: MainRoute) =>
  left.dst === right.dst && (left.metric ?? 0) === (right.metric ?? 0);

/**
 * What putting the covering routes back takes from the table as it is now:
 * the covering routes that are missing, and the split routes of this run
 * that are still there. Nothing else is touched.
 */
export const restoreChange = (
  routes: readonly MainRoute[],
  plan: RouteSplitPlan,
) => ({
  add: plan.covering.filter(
    (route) =>
      !routes.some(
        (current) => !isSplitRoute(current) && sameRouteSlot(current, route),
      ),
  ),
  remove: plan.split.filter((route) =>
    routes.some(
      (current) => isSplitRoute(current) && sameRouteSlot(current, route),
    ),
  ),
});

/** The interrupted run's split routes do not show which route they replaced. */
export class EgressLeftoverRoutesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EgressLeftoverRoutesError';
  }
}

/**
 * Split routes an interrupted run left behind, and the covering route to put
 * back first when the run had already removed it. The covering route is read
 * from the split routes alone, never from the gateway's current subnet, which
 * may have changed since: they are the siblings along the path from the
 * covering route down to the subnet that was split, added shallowest first,
 * so the shallowest one's parent is the covering route. A range the plan left
 * out must still have its own route. Throws `EgressLeftoverRoutesError` when
 * the split routes do not fit one such path, rather than guess. The route
 * comes back without its original `proto`, which the split routes do not
 * keep. Null when nothing was left behind.
 */
export const leftoverRestore = (
  routes: readonly MainRoute[],
): { restore: MainRoute[]; leftovers: MainRoute[] } | null => {
  const leftovers = routes.filter(isSplitRoute);
  if (!leftovers.length) return null;
  const unclear = (why: string) =>
    new EgressLeftoverRoutesError(
      `Rebroid found ${leftovers.length} temporary route${leftovers.length === 1 ? '' : 's'} of an interrupted attach but cannot tell which route ${leftovers.length === 1 ? 'it' : 'they'} replaced: ${why}`,
    );
  if (new Set(leftovers.map(hopKey)).size > 1)
    throw unclear('they have different next hops.');
  const pieces = leftovers
    .map(({ dst }) => parseCidr(dst))
    .sort((left, right) => left.length - right.length);
  const shallowest = pieces[0];
  const deepest = pieces[pieces.length - 1];
  if (shallowest.length === 0)
    throw unclear('one of them is the default route.');
  const covering = formatCidr({
    address: (shallowest.address & mask(shallowest.length - 1)) >>> 0,
    length: shallowest.length - 1,
  });
  const hole = formatCidr({
    address: (deepest.address ^ (2 ** (32 - deepest.length))) >>> 0,
    length: deepest.length,
  });
  const path = cidrComplement(covering, hole);
  const left = new Set(leftovers.map(({ dst }) => dst));
  const own = new Set(
    routes.filter((route) => !isSplitRoute(route)).map(({ dst }) => dst),
  );
  if (
    leftovers.some(({ dst }) => !path.includes(dst)) ||
    path.some((dst) => !left.has(dst) && !own.has(dst))
  )
    throw unclear('they do not split one route.');
  if (own.has(covering)) return { restore: [], leftovers };
  const [first] = leftovers;
  return {
    restore: [{ ...sameHop(first), dst: covering }],
    leftovers,
  };
};
