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

/** One IPv4 main-table route as `ip -4 -j route show table main` reports it. */
export interface MainRoute {
  /** CIDR; a host route is `/32`. */
  dst: string;
  gateway?: string;
  dev?: string;
  protocol?: string;
  scope?: string;
  metric?: number;
  prefsrc?: string;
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

/**
 * Merges CIDRs into the fewest that cover exactly the same addresses, for
 * putting back covering routes from the split routes a run left behind.
 */
export const aggregateCidrs = (values: readonly string[]): string[] => {
  const contains = (outer: Cidr, inner: Cidr) =>
    outer.length <= inner.length &&
    (inner.address & mask(outer.length)) >>> 0 === outer.address;
  const unique = [
    ...new Map(
      values.map(parseCidr).map((cidr) => [formatCidr(cidr), cidr]),
    ).values(),
  ];
  let cidrs = unique.filter(
    (cidr) => !unique.some((other) => other !== cidr && contains(other, cidr)),
  );
  for (let changed = true; changed;) {
    changed = false;
    cidrs.sort(
      (left, right) =>
        left.address - right.address || left.length - right.length,
    );
    for (let index = 0; index + 1 < cidrs.length; index += 1) {
      const left = cidrs[index];
      const right = cidrs[index + 1];
      if (left.length !== right.length || left.length === 0) continue;
      const parent = (left.address & mask(left.length - 1)) >>> 0;
      if (parent !== left.address) continue;
      if (right.address !== left.address + 2 ** (32 - left.length)) continue;
      cidrs = [
        ...cidrs.slice(0, index),
        { address: parent, length: left.length - 1 },
        ...cidrs.slice(index + 2),
      ];
      changed = true;
      break;
    }
  }
  return cidrs.map(formatCidr);
};

/** Reads `ip -4 -j route show table main` output; skips entries it cannot use. */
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
    const text = (key: string) =>
      typeof record[key] === 'string' && tokenPattern.test(record[key])
        ? record[key]
        : undefined;
    const route: MainRoute = { dst };
    const gateway = text('gateway');
    if (gateway && ipv4Pattern.test(gateway)) route.gateway = gateway;
    const dev = text('dev');
    if (dev) route.dev = dev;
    const protocol =
      typeof record.protocol === 'number'
        ? String(record.protocol)
        : text('protocol');
    if (protocol) route.protocol = protocol;
    const scope = text('scope');
    if (scope) route.scope = scope;
    if (typeof record.metric === 'number' && Number.isInteger(record.metric))
      route.metric = record.metric;
    const prefsrc = text('prefsrc');
    if (prefsrc && ipv4Pattern.test(prefsrc)) route.prefsrc = prefsrc;
    return [route];
  });
};

/** The route as `ip route` arguments, the same way it was listed. */
export const routeSpec = (route: MainRoute): string => {
  const parts = [route.dst];
  if (route.gateway) parts.push('via', route.gateway);
  if (route.dev) parts.push('dev', route.dev);
  if (route.protocol) parts.push('proto', route.protocol);
  if (route.scope) parts.push('scope', route.scope);
  if (route.metric !== undefined) parts.push('metric', String(route.metric));
  if (route.prefsrc) parts.push('src', route.prefsrc);
  return parts.join(' ');
};

const isSplitRoute = (route: MainRoute) =>
  route.protocol === String(EGRESS_SPLIT_ROUTE_PROTO);

/** Same next hop, device and metric: routes that only differ by destination. */
const hopKey = (route: MainRoute) =>
  JSON.stringify([
    route.gateway ?? null,
    route.dev ?? null,
    route.metric ?? null,
  ]);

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
  const taken = new Set(routes.map(({ dst }) => dst));
  const split = covering.flatMap((route) =>
    cidrComplement(route.dst, egressSubnet)
      .filter((dst) => !taken.has(dst))
      .map((dst): MainRoute => ({
        dst,
        ...(route.gateway ? { gateway: route.gateway } : {}),
        ...(route.dev ? { dev: route.dev } : {}),
        protocol: String(EGRESS_SPLIT_ROUTE_PROTO),
        ...(route.scope ? { scope: route.scope } : {}),
        ...(route.metric !== undefined ? { metric: route.metric } : {}),
        ...(route.prefsrc ? { prefsrc: route.prefsrc } : {}),
      })),
  );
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

/**
 * Split routes an interrupted run left behind, and the covering routes to put
 * back first when the run had already removed them: each group of split
 * routes with one next hop, plus the egress subnet, merges back into the
 * route it replaced. Null when nothing was left behind.
 */
export const leftoverRestore = (
  routes: readonly MainRoute[],
  egressSubnet: string,
): { restore: MainRoute[]; leftovers: MainRoute[] } | null => {
  const leftovers = routes.filter(isSplitRoute);
  if (!leftovers.length) return null;
  const present = routes.filter(
    (route) => !isSplitRoute(route) && cidrContains(route.dst, egressSubnet),
  );
  if (present.length) return { restore: [], leftovers };
  const groups = new Map<string, MainRoute[]>();
  for (const route of leftovers)
    groups.set(hopKey(route), [...(groups.get(hopKey(route)) ?? []), route]);
  const restore = [...groups.values()].flatMap((group) => {
    const [first] = group;
    return aggregateCidrs([...group.map(({ dst }) => dst), egressSubnet])
      .filter((dst) => cidrContains(dst, egressSubnet))
      .map((dst): MainRoute => ({
        dst,
        ...(first.gateway ? { gateway: first.gateway } : {}),
        ...(first.dev ? { dev: first.dev } : {}),
        ...(first.scope ? { scope: first.scope } : {}),
        ...(first.metric !== undefined ? { metric: first.metric } : {}),
        ...(first.prefsrc ? { prefsrc: first.prefsrc } : {}),
      }));
  });
  return { restore, leftovers };
};
