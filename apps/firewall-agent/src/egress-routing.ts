import {
  EGRESS_ROUTE_TABLE_MAX,
  EGRESS_ROUTE_TABLE_MIN,
  EGRESS_RULE_PRIORITY_GATEWAY,
  EGRESS_RULE_PRIORITY_MAIN,
  EGRESS_RULE_PRIORITY_MAX,
  EGRESS_RULE_PRIORITY_MIN,
  EGRESS_UNREACHABLE_METRIC,
  type FirewallPolicy,
  type FirewallPolicyEgress,
} from "@rebroid/core/firewall/policy";
import type { FirewallCommandRunner } from "./firewall";
import { log } from "./log";

export type RoutedPolicy = FirewallPolicy & { egress: FirewallPolicyEgress };

/** Whether devices can be routed through egress gateways on this host, reported by `/v1/health`. */
export interface EgressRoutingSupport {
  supported: boolean;
  /** Why not, for the Egress gateways page; null when supported. */
  reason: string | null;
}

const egressRoutingSupported: EgressRoutingSupport = {
  supported: true,
  reason: null,
};

/**
 * The routing protocol ID (`ip rule … protocol`, `ip route … proto`) the agent tags its rules and
 * routes with. Entries in its priority and table ranges without the tag belong to someone else.
 */
const ROUTING_PROTOCOL = 210;

export const routedPolicies = (policies: Iterable<FirewallPolicy>) =>
  [...policies].filter((policy): policy is RoutedPolicy =>
    Boolean(policy.egress),
  );

interface ListedRule {
  priority?: number;
  src?: string;
  srclen?: number;
  iif?: string;
  oif?: string;
  fwmark?: string;
  table?: string;
  suppress_prefixlen?: number;
  protocol?: string;
  [key: string]: unknown;
}

interface ListedRoute {
  type?: string;
  dst?: string;
  gateway?: string;
  dev?: string;
  metric?: number;
  table?: string;
  protocol?: string;
}

/** Rule selectors this agent never sets; a rule with any of them is not one it installed. */
const FOREIGN_RULE_SELECTORS = [
  "not",
  "dst",
  "fwmark",
  "oif",
  "tos",
  "dsfield",
  "l3mdev",
  "uid_start",
  "ipproto",
  "sport",
  "dport",
  "suppress_ifgroup",
];

const ruleKey = (rule: {
  priority: number;
  src: string;
  iif: string;
  table: string;
  suppress?: number;
}) =>
  [rule.priority, rule.src, rule.iif, rule.table, rule.suppress ?? ""].join(
    "|",
  );

const listedRuleKey = (rule: ListedRule) => {
  if (
    rule.priority === undefined ||
    rule.src === undefined ||
    rule.iif === undefined ||
    rule.table === undefined ||
    (rule.srclen !== undefined && rule.srclen !== 32) ||
    FOREIGN_RULE_SELECTORS.some((selector) => selector in rule)
  ) {
    return null;
  }
  return ruleKey({
    priority: rule.priority,
    src: rule.src,
    iif: rule.iif,
    table: rule.table,
    suppress: rule.suppress_prefixlen,
  });
};

const routeKey = (route: ListedRoute) =>
  [
    route.type ?? "unicast",
    route.dst,
    route.type && route.type !== "unicast"
      ? ""
      : `${route.gateway ?? ""}@${route.dev ?? ""}`,
    route.metric ?? 0,
  ].join("|");

const tagged = ({ protocol }: { protocol?: string }) =>
  protocol === String(ROUTING_PROTOCOL);

const isOwnedRule = (rule: ListedRule) =>
  tagged(rule) &&
  rule.priority !== undefined &&
  rule.priority >= EGRESS_RULE_PRIORITY_MIN &&
  rule.priority <= EGRESS_RULE_PRIORITY_MAX;

/** The table of a route the agent installed, or null for anyone else's route. */
const ownedTable = (route: ListedRoute) => {
  if (!tagged(route) || !route.table || !/^\d+$/.test(route.table)) {
    return null;
  }
  const id = Number(route.table);
  return id >= EGRESS_ROUTE_TABLE_MIN && id <= EGRESS_ROUTE_TABLE_MAX
    ? id
    : null;
};

interface DesiredTable {
  /** Keys of the routes the table holds, as `routeKey` lists them. */
  routes: Set<string>;
  /** `ip -batch` lines that install them. */
  commands: string[];
}

interface DesiredRouting {
  rules: Map<string, string>;
  tables: Map<number, DesiredTable>;
  /** Egress bridges that don't exist on the host, whose tables only answer unreachable. */
  missingBridges: Set<string>;
}

const unreachableRoute = (table: number) => ({
  key: routeKey({
    type: "unreachable",
    dst: "default",
    metric: EGRESS_UNREACHABLE_METRIC,
  }),
  command: `route replace unreachable default metric ${EGRESS_UNREACHABLE_METRIC} proto ${ROUTING_PROTOCOL} table ${table}`,
});

/**
 * A gateway's table holds a default route via the gateway and a higher-metric unreachable default.
 * While the egress bridge is missing (the engine is re-creating the network, or the gateway is
 * gone), the route via the gateway can't exist, so only the unreachable default is installed.
 */
const desiredTable = (
  { gatewayIp, egressBridge, table }: FirewallPolicyEgress,
  bridgePresent: boolean,
): DesiredTable => {
  const unreachable = unreachableRoute(table);
  if (!bridgePresent) {
    return {
      routes: new Set([unreachable.key]),
      commands: [unreachable.command],
    };
  }
  return {
    routes: new Set([
      routeKey({ dst: "default", gateway: gatewayIp, dev: egressBridge }),
      unreachable.key,
    ]),
    commands: [
      `route replace default via ${gatewayIp} dev ${egressBridge} proto ${ROUTING_PROTOCOL} table ${table}`,
      unreachable.command,
    ],
  };
};

const desiredRouting = (
  policies: Iterable<FirewallPolicy>,
  linkExists: (name: string) => boolean,
) => {
  const desired: DesiredRouting = {
    rules: new Map(),
    tables: new Map(),
    missingBridges: new Set(),
  };
  for (const { containerIp, egress } of routedPolicies(policies)) {
    const selector = `from ${containerIp} iif ${egress.sourceBridge}`;
    const rule = {
      src: containerIp,
      iif: egress.sourceBridge,
    };
    desired.rules.set(
      ruleKey({
        ...rule,
        priority: EGRESS_RULE_PRIORITY_MAIN,
        table: "main",
        suppress: 0,
      }),
      `rule add ${selector} priority ${EGRESS_RULE_PRIORITY_MAIN} lookup main suppress_prefixlength 0 protocol ${ROUTING_PROTOCOL}`,
    );
    desired.rules.set(
      ruleKey({
        ...rule,
        priority: EGRESS_RULE_PRIORITY_GATEWAY,
        table: String(egress.table),
      }),
      `rule add ${selector} priority ${EGRESS_RULE_PRIORITY_GATEWAY} lookup ${egress.table} protocol ${ROUTING_PROTOCOL}`,
    );
    const bridgePresent = linkExists(egress.egressBridge);
    if (!bridgePresent) desired.missingBridges.add(egress.egressBridge);
    desired.tables.set(egress.table, desiredTable(egress, bridgePresent));
  }
  return desired;
};

const deleteRuleCommand = (rule: ListedRule) =>
  [
    `rule del priority ${rule.priority}`,
    rule.src === undefined
      ? ""
      : ` from ${rule.src}${rule.srclen === undefined ? "" : `/${rule.srclen}`}`,
    rule.iif === undefined ? "" : ` iif ${rule.iif}`,
    rule.oif === undefined ? "" : ` oif ${rule.oif}`,
    rule.fwmark === undefined ? "" : ` fwmark ${rule.fwmark}`,
    rule.table === undefined ? "" : ` lookup ${rule.table}`,
    ` protocol ${ROUTING_PROTOCOL}`,
  ].join("");

const deleteRouteCommand = (route: ListedRoute, table: number) =>
  [
    "route del",
    route.type && route.type !== "unicast" ? ` ${route.type}` : "",
    ` ${route.dst}`,
    route.gateway === undefined ? "" : ` via ${route.gateway}`,
    route.dev === undefined ? "" : ` dev ${route.dev}`,
    route.metric === undefined ? "" : ` metric ${route.metric}`,
    ` proto ${ROUTING_PROTOCOL} table ${table}`,
  ].join("");

const sameKeys = <T>(left: ReadonlySet<T>, right: ReadonlySet<T>) =>
  left.size === right.size && [...left].every((key) => right.has(key));

/** Returns null when the output isn't a JSON array. */
const parseJsonArray = <T>(output: string): T[] | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(output || "[]");
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  return parsed.filter(
    (entry): entry is T => typeof entry === "object" && entry !== null,
  );
};

/** The host's IPv4 rules and routes, read once per reconcile, and what the policies need. */
export interface HostRouting {
  rules: ListedRule[];
  routes: ListedRoute[];
  desired: DesiredRouting;
}

/**
 * Host policy routing for routed devices (iproute2). Two rules per device match its IP and its
 * per-app bridge: the main table without its default route, then the gateway's table, which holds
 * a default route via the gateway and a higher-metric unreachable default. The agent tags what it
 * installs with its own routing protocol ID, in fixed ranges of rule priorities and table IDs, and
 * only ever removes tagged entries there.
 *
 * Callers read the host once, then commit the forwarding drop rules between `removeStale` and
 * `install`, so every partial state fails closed: routes go in after the drop rules and come out
 * before them.
 */
export class EgressRouting {
  constructor(private readonly runner: FirewallCommandRunner) {}

  /**
   * Reads the host's rules and routes and what the policies need on this host. Returns null when
   * no policy is routed and iproute2 can't list them: nothing of ours can be installed then.
   */
  read(policies: Iterable<FirewallPolicy>): HostRouting | null {
    const routed = routedPolicies(policies);
    const required = routed.length > 0;
    const rules = this.list<ListedRule>(
      ["-4", "rule", "show"],
      "policy routing rules",
      required,
    );
    const routes =
      rules &&
      this.list<ListedRoute>(
        ["-4", "route", "show", "table", "all"],
        "routing tables",
        required,
      );
    if (!rules || !routes) return null;
    // A route through an interface proves it exists (the kernel deletes routes with their
    // interface; a Docker bridge always has its address's local route), so interfaces are listed
    // only when a gateway's bridge has no route at all.
    const routedThrough = new Set(
      routes
        .map(({ dev }) => dev)
        .filter((dev): dev is string => typeof dev === "string"),
    );
    let links: Set<string> | undefined;
    const linkExists = (name: string) => {
      if (routedThrough.has(name)) return true;
      links ??= new Set(
        (
          this.list<{ ifname?: unknown }>(
            ["link", "show"],
            "interfaces",
            true,
          ) ?? []
        )
          .map(({ ifname }) => ifname)
          .filter((ifname): ifname is string => typeof ifname === "string"),
      );
      return links.has(name);
    };
    return { rules, routes, desired: desiredRouting(routed, linkExists) };
  }

  /**
   * Removes owned rules and routes that the policies do not need. Returns the host's routing as
   * it is afterwards, for `install`.
   */
  removeStale(host: HostRouting): HostRouting {
    const { desired } = host;
    const staleRules = host.rules.filter(
      (rule) =>
        isOwnedRule(rule) && !desired.rules.has(listedRuleKey(rule) ?? ""),
    );
    const commands = staleRules.map(deleteRuleCommand);
    const flushed = new Set<number>();
    const staleRoutes = new Set<ListedRoute>();
    for (const route of host.routes) {
      const table = ownedTable(route);
      if (table === null) continue;
      const wanted = desired.tables.get(table);
      if (!wanted) {
        staleRoutes.add(route);
        if (flushed.has(table)) continue;
        flushed.add(table);
        commands.push(`route flush table ${table} proto ${ROUTING_PROTOCOL}`);
      } else if (!wanted.routes.has(routeKey(route))) {
        staleRoutes.add(route);
        commands.push(deleteRouteCommand(route, table));
      }
    }
    this.batch(commands);
    return {
      ...host,
      rules: host.rules.filter((rule) => !staleRules.includes(rule)),
      routes: host.routes.filter((route) => !staleRoutes.has(route)),
    };
  }

  /**
   * Adds the routes and rules the policies need. Reverse-path filtering needs no change, even in
   * strict mode: the kernel checks a reply arriving on the egress bridge with the forward route's
   * input interface, which matches the device's gateway rule.
   */
  install(host: HostRouting) {
    const { desired } = host;
    if (!desired.rules.size) return;
    for (const bridge of desired.missingBridges) {
      log.warn(
        `Egress bridge ${bridge} is missing. Devices routed through it have no internet until its network is back.`,
        { bridge },
      );
    }
    const installed = new Set(
      host.rules
        .filter(isOwnedRule)
        .map(listedRuleKey)
        .filter((key) => key !== null),
    );
    // Routes first: a rule pointing at an empty table would fall through to the main default.
    const commands = [...desired.tables.values()].flatMap(
      (table) => table.commands,
    );
    for (const [key, command] of desired.rules) {
      if (!installed.has(key)) commands.push(command);
    }
    this.batch(commands);
  }

  /** Policy routing needs iproute2; busybox `ip` has no JSON output, batches or large table IDs. */
  support(): EgressRoutingSupport {
    return this.runner.run("ip", ["-j", "-4", "rule", "show"], {
      ignoreFailure: true,
    }).ok
      ? egressRoutingSupported
      : {
          supported: false,
          reason:
            "The firewall agent can't manage policy routing (iproute2 is missing).",
        };
  }

  /**
   * Whether the host's owned rules and routes are exactly what the policies need. Other tools
   * (systemd-networkd, NetworkManager, an engine restart) can remove rules they didn't create.
   */
  inPlace(policies: Iterable<FirewallPolicy>) {
    const host = this.read(policies);
    if (!host) return true;
    const { desired } = host;
    const rules = new Set(
      host.rules.filter(isOwnedRule).map((rule) => listedRuleKey(rule) ?? ""),
    );
    if (!sameKeys(rules, new Set(desired.rules.keys()))) return false;
    const tables = new Map<number, Set<string>>();
    for (const route of host.routes) {
      const table = ownedTable(route);
      if (table === null) continue;
      const routes = tables.get(table) ?? new Set();
      routes.add(routeKey(route));
      tables.set(table, routes);
    }
    if (!sameKeys(new Set(tables.keys()), new Set(desired.tables.keys()))) {
      return false;
    }
    return [...tables].every(([table, routes]) =>
      sameKeys(routes, desired.tables.get(table)?.routes ?? new Set()),
    );
  }

  /** Lists with `ip -j`. An optional listing that fails or can't be parsed counts as unavailable. */
  private list<T>(args: string[], what: string, required: boolean) {
    const result = this.runner.run("ip", ["-j", ...args], {
      ignoreFailure: !required,
    });
    if (!result.ok) return null;
    const entries = parseJsonArray<T>(result.output);
    if (!entries && required) throw new Error(`Could not read the ${what}.`);
    return entries;
  }

  private batch(commands: string[]) {
    if (!commands.length) return;
    this.runner.run("ip", ["-batch", "-"], {
      input: `${commands.join("\n")}\n`,
    });
  }
}
