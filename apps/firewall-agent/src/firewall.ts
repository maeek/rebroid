import { execFileSync } from "node:child_process";
import {
  egressChainName,
  firewallChainName,
  LOCAL_NETWORK_CIDRS,
  type FirewallPolicy,
} from "@rebroid/core/firewall/policy";
import {
  EgressRouting,
  routedPolicies,
  type EgressRoutingSupport,
  type RoutedPolicy,
} from "./egress-routing";

const IPTABLES_LOCK_WAIT = "5";
/** ip6tables errors that mean the host can't filter IPv6: no binary, or no IPv6 in the kernel. */
const IPV6_FILTERING_MISSING =
  /\bENOENT\b|Address family not supported|Protocol not supported|Table does not exist/i;

/** What the rules of one firewall service are called on the host. */
interface RuleNames {
  root: string;
  input: string;
  ipv6: string;
  app: (applicationId: string) => string;
  /** Finds the chain of a policy in a listing, also of one that is gone. */
  ownedChain: RegExp;
  nftTable: string;
  /** Whether it may use policy routing, which has one range of tables and priorities for the whole host. */
  routes: boolean;
}

const ruleNames: RuleNames = {
  root: "REBROID_FW",
  input: "REBROID_FW_IN",
  ipv6: "REBROID_FW6",
  app: firewallChainName,
  ownedChain: /^-N ((?:RB_APP|RB_EG)_[A-Z0-9]{1,16})$/,
  nftTable: "rebroid_fw",
  routes: true,
};

/**
 * For the service beside a host agent, which may share its host with the
 * service of a Rebroid or of another agent: the two never touch each other's
 * rules. `namespace` is eight hexadecimal digits, as a chain's name holds no more.
 */
const ruleNamesIn = (namespace: string): RuleNames => {
  const own = namespace.toUpperCase();
  return {
    root: `REBROID_FW_${own}`,
    input: `REBROID_FW_IN_${own}`,
    ipv6: `REBROID_FW6_${own}`,
    app: (applicationId) => firewallChainName(applicationId, `RB_${own}`),
    ownedChain: new RegExp(`^-N (RB_${own}_[A-Z0-9]{1,16})$`),
    nftTable: `rebroid_fw_${namespace.toLowerCase()}`,
    routes: false,
  };
};

const noRouting: EgressRoutingSupport = {
  supported: false,
  reason: "The firewall beside a host agent does not route through gateways.",
};

const assertRoutes = ({ routes }: RuleNames, routed: RoutedPolicy[]) => {
  if (!routes && routed.length > 0) throw new Error(noRouting.reason ?? "");
};

// Docker's embedded resolver forwards lookups from the device's own network
// namespace, so an internet-only device must still reach a LAN resolver.
const DNS_PROTOCOLS = ["udp", "tcp"] as const;

const startupFirst = (policies: Map<string, FirewallPolicy>) =>
  [...policies.values()].sort(
    (a, b) => Number(Boolean(b.startup)) - Number(Boolean(a.startup)),
  );

/**
 * Fail-closed layer for a routed device: DNS only through the gateway, internet only through the
 * egress bridge, local addresses direct (filtered by the device's own chain when it has one).
 */
const egressChainRules = (chain: string, egressBridge: string) => [
  ...DNS_PROTOCOLS.map(
    (protocol) =>
      `-A ${chain} ! -o ${egressBridge} -p ${protocol} --dport 53 -j DROP`,
  ),
  `-A ${chain} -o ${egressBridge} -j RETURN`,
  ...LOCAL_NETWORK_CIDRS.map((cidr) => `-A ${chain} -d ${cidr} -j RETURN`),
  `-A ${chain} -j DROP`,
];

const restrictedChainRules = (chain: string, policy: FirewallPolicy) => {
  // Allowed traffic returns to the engine's own forwarding rules. ACCEPT here would end FORWARD
  // and skip Docker's isolation between networks, letting a restricted device reach other devices.
  const rules = policy.allowCidrs.map(
    (cidr) => `-A ${chain} -d ${cidr} -j RETURN`,
  );
  if (policy.allowInternet) {
    for (const protocol of DNS_PROTOCOLS) {
      rules.push(`-A ${chain} -p ${protocol} --dport 53 -j RETURN`);
    }
    for (const cidr of LOCAL_NETWORK_CIDRS) {
      rules.push(`-A ${chain} -d ${cidr} -j REJECT`);
    }
  } else {
    rules.push(`-A ${chain} -j REJECT`);
  }
  return rules;
};

/** Policies whose containers may not open connections to the host, startup guards first. */
const hostBlockingPolicies = (policies: Map<string, FirewallPolicy>) =>
  startupFirst(policies).filter((policy) => policy.blockHost);

/**
 * The engine's resolver may forward a container's lookups to the host. A routed container resolves
 * through its gateway instead.
 */
const mayAskHostForDns = (policy: FirewallPolicy) =>
  Boolean(policy.allowInternet) && !policy.egress;

/**
 * Allowed traffic returns to the host's own input rules. Only replies pass by connection state: a
 * connection the container opened before the rules were installed must not outlive them.
 */
const hostBlockingRules = (chain: string, policy: FirewallPolicy) => {
  const source = `-A ${chain} -s ${policy.containerIp}`;
  return [
    `${source} -m conntrack --ctstate RELATED,ESTABLISHED --ctdir REPLY -j RETURN`,
    ...(mayAskHostForDns(policy)
      ? DNS_PROTOCOLS.map(
          (protocol) => `${source} -p ${protocol} --dport 53 -j RETURN`,
        )
      : []),
    `${source} -j DROP`,
  ];
};

/** Removes every jump from `from` to `to` and, when wanted, inserts one at the top. */
const replaceJump = (
  listing: string[],
  from: string,
  to: string,
  wanted: boolean,
) => [
  ...listing
    .filter((rule) => rule === `-A ${from} -j ${to}`)
    .map((rule) => `-D ${rule.slice(3)}`),
  ...(wanted ? [`-I ${from} 1 -j ${to}`] : []),
];

export interface FirewallReconcileOptions {
  /**
   * Whether earlier policies may have left policy routing or the IPv6 chain on the host. Without
   * it, and without routed policies, neither is read or cleaned up. Defaults to true.
   */
  routingInstalled?: boolean;
}

export interface FirewallAdapter {
  name: string;
  /**
   * Installs exactly these policies. Throws `PartialFirewallUpdateError` when it failed after
   * changing the host; any other error left the host as it was.
   */
  reconcile(
    policies: Map<string, FirewallPolicy>,
    options?: FirewallReconcileOptions,
  ): void;
  /** Probes the host; never throws. */
  egressRoutingSupport(): EgressRoutingSupport;
  /** Whether the host's policy routing still matches these installed policies. */
  routingInPlace(policies: Map<string, FirewallPolicy>): boolean;
}

export interface FirewallCommandRunner {
  run(
    binary: string,
    args: string[],
    options?: { ignoreFailure?: boolean; input?: string },
  ): {
    ok: boolean;
    output: string;
    /** Why an ignored failure failed. */
    error?: string;
  };
}

class ExecFileFirewallCommandRunner implements FirewallCommandRunner {
  run(
    binary: string,
    args: string[],
    options: { ignoreFailure?: boolean; input?: string } = {},
  ) {
    try {
      return {
        ok: true,
        output: execFileSync(binary, args, {
          encoding: "utf8",
          input: options.input,
          // Hosts with large third-party rule sets list more than Node's 1 MiB default.
          maxBuffer: 64 * 1024 * 1024,
          stdio: ["pipe", "pipe", "pipe"],
        }),
      };
    } catch (error) {
      if (options.ignoreFailure) {
        return {
          ok: false,
          output: "",
          error: error instanceof Error ? error.message : String(error),
        };
      }
      throw error;
    }
  }
}

const defaultCommandRunner = new ExecFileFirewallCommandRunner();

/**
 * Thrown when a reconcile failed after it had already changed the host. Installing takes several
 * steps (routes, forwarding rules, routes again), so the caller must reinstall the committed policies.
 */
export class PartialFirewallUpdateError extends Error {
  constructor(cause: unknown) {
    super("The firewall update failed after changing the host.", { cause });
  }
}

/** Records whether any host change was made or attempted since the last reset. */
class ChangeTrackingRunner implements FirewallCommandRunner {
  changed = false;

  constructor(private readonly runner: FirewallCommandRunner) {}

  run(
    binary: string,
    args: string[],
    options?: { ignoreFailure?: boolean; input?: string },
  ) {
    // `ip -batch` stops at a failing line but keeps the lines before it.
    if (binary === "ip" && args[0] === "-batch") this.changed = true;
    const result = this.runner.run(binary, args, options);
    // Restore batches and nft scripts are atomic: they change nothing unless they succeed.
    if (
      result.ok &&
      (binary === "iptables-restore" ||
        binary === "ip6tables-restore" ||
        (binary === "nft" && args[0] === "-f"))
    ) {
      this.changed = true;
    }
    return result;
  }

  track(install: () => void) {
    this.changed = false;
    try {
      install();
    } catch (error) {
      if (this.changed) throw new PartialFirewallUpdateError(error);
      throw error;
    }
  }
}

export class IptablesAdapter implements FirewallAdapter {
  readonly name: string;

  private readonly runner: ChangeTrackingRunner;
  private readonly routing: EgressRouting;

  constructor(
    private readonly anchor: "DOCKER-USER" | "FORWARD",
    runner: FirewallCommandRunner = defaultCommandRunner,
    private readonly names: RuleNames = ruleNames,
  ) {
    this.name =
      anchor === "DOCKER-USER" ? "docker-iptables" : "podman-iptables";
    this.runner = new ChangeTrackingRunner(runner);
    this.routing = new EgressRouting(this.runner);
  }

  reconcile(
    policies: Map<string, FirewallPolicy>,
    { routingInstalled = true }: FirewallReconcileOptions = {},
  ) {
    this.runner.track(() =>
      this.install(policies, routingInstalled && this.names.routes),
    );
  }

  /** Routed devices also need their IPv6 dropped, unless the host has no IPv6 to forward. */
  egressRoutingSupport(): EgressRoutingSupport {
    if (!this.names.routes) return noRouting;
    const support = this.routing.support();
    if (!support.supported) return support;
    const listing = this.runner.run(
      "ip6tables",
      ["--wait", IPTABLES_LOCK_WAIT, "-S", "FORWARD"],
      { ignoreFailure: true },
    );
    if (listing.ok || this.ipv6Unavailable(listing.error)) return support;
    return {
      supported: false,
      reason:
        "The firewall agent can't read the host's ip6tables rules, so it can't block IPv6 from routed devices.",
    };
  }

  routingInPlace(policies: Map<string, FirewallPolicy>) {
    return !this.names.routes || this.routing.inPlace(policies.values());
  }

  private install(
    policies: Map<string, FirewallPolicy>,
    routingInstalled: boolean,
  ) {
    const { routing, names } = this;
    const routed = routedPolicies(policies.values());
    assertRoutes(names, routed);
    const routingActive = routed.length > 0 || routingInstalled;
    // Fail closed: routes that are no longer wanted go before their drop rules.
    const host = routingActive ? routing.read(policies.values()) : null;
    const routingAfterCleanup = host && routing.removeStale(host);

    const listing = this.runner.run("iptables", [
      "--wait",
      IPTABLES_LOCK_WAIT,
      "-S",
    ]);
    if (!listing.ok)
      throw new Error("Could not read the iptables filter table.");

    const rules = listing.output.split("\n");
    const activeChains = new Set([names.root]);
    const declarations = [`:${names.root} - [0:0]`];
    const updates: string[] = [];
    const declare = (chain: string) => {
      if (activeChains.has(chain)) {
        throw new Error(`Firewall policies share the iptables chain ${chain}.`);
      }
      activeChains.add(chain);
      declarations.push(`:${chain} - [0:0]`);
    };
    for (const policy of startupFirst(policies)) {
      // A routed device's rules also match its per-app bridge, like its policy routes.
      const source = policy.egress
        ? `-s ${policy.containerIp} -i ${policy.egress.sourceBridge}`
        : `-s ${policy.containerIp}`;
      if (policy.egress) {
        const chain = egressChainName(policy.applicationId);
        declare(chain);
        updates.push(
          ...egressChainRules(chain, policy.egress.egressBridge),
          `-A ${names.root} ${source} -j ${chain}`,
        );
      }
      if (policy.enabled) {
        const chain = names.app(policy.applicationId);
        declare(chain);
        updates.push(
          ...restrictedChainRules(chain, policy),
          `-A ${names.root} ${source} -j ${chain}`,
        );
      }
      if (policy.egress) {
        const { sourceBridge, egressBridge } = policy.egress;
        // Accept ahead of the engine's isolation between networks, which would drop the hop to the
        // egress bridge. Destination filtering above has already run.
        updates.push(
          `-A ${names.root} ${source} -o ${egressBridge} -j ACCEPT`,
          `-A ${names.root} -d ${policy.containerIp} -i ${egressBridge} -o ${sourceBridge} -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT`,
        );
      }
    }
    updates.push(...replaceJump(rules, this.anchor, names.root, true));

    // Routed devices may not use the host's resolvers, which Docker's DNS forwards to. Their drops
    // come before every rule that lets traffic pass.
    const hostBlocking = hostBlockingPolicies(policies);
    const inputChainWanted = routed.length > 0 || hostBlocking.length > 0;
    const inputChainExists = rules.includes(`-N ${names.input}`);
    if (inputChainWanted || inputChainExists) {
      declarations.push(`:${names.input} - [0:0]`);
      for (const { containerIp, egress } of routed) {
        for (const protocol of DNS_PROTOCOLS) {
          updates.push(
            `-A ${names.input} -s ${containerIp} -i ${egress.sourceBridge} -p ${protocol} --dport 53 -j DROP`,
          );
        }
      }
      updates.push(
        ...hostBlocking.flatMap((policy) =>
          hostBlockingRules(names.input, policy),
        ),
        ...replaceJump(rules, "INPUT", names.input, inputChainWanted),
      );
    }
    if (!this.restore("iptables-restore", [...declarations, ...updates]).ok) {
      throw new Error("Could not commit the iptables firewall rules.");
    }
    const ipv6ChainUnused = routingActive && this.commitIpv6(routed);

    if (routingAfterCleanup) routing.install(routingAfterCleanup);

    // Retire obsolete chains only after the new forwarding path is committed.
    // If any chain is still referenced, deletion fails and this batch is discarded.
    const staleChains = rules
      .map((rule) => names.ownedChain.exec(rule)?.[1])
      .filter(
        (chain): chain is string =>
          chain !== undefined && !activeChains.has(chain),
      );
    if (inputChainExists && !inputChainWanted) staleChains.push(names.input);
    if (staleChains.length) {
      this.restore(
        "iptables-restore",
        [
          ...staleChains.map((chain) => `-F ${chain}`),
          ...staleChains.map((chain) => `-X ${chain}`),
        ],
        true,
      );
    }
    if (ipv6ChainUnused) {
      this.restore("ip6tables-restore", [`-X ${names.ipv6}`], true);
    }
  }

  /**
   * Drops IPv6 arriving on routed devices' per-app bridges, since only IPv4 is routed through a
   * gateway. A host without IPv6 has nothing to drop. Returns whether the chain is no longer
   * needed and can be retired.
   */
  private commitIpv6(routed: RoutedPolicy[]) {
    const { ipv6 } = this.names;
    const listing = this.runner.run(
      "ip6tables",
      ["--wait", IPTABLES_LOCK_WAIT, "-S"],
      { ignoreFailure: true },
    );
    if (!listing.ok) {
      // Without routed devices there is nothing to protect, and a chain that can't be read stays.
      if (!routed.length || this.ipv6Unavailable(listing.error)) return false;
      throw new Error("Could not read the ip6tables filter table.");
    }
    const rules = listing.output.split("\n");
    const exists = rules.includes(`-N ${ipv6}`);
    if (!routed.length && !exists) return false;
    // Docker creates DOCKER-USER for IPv6 only when its ip6tables support is on.
    const anchor = rules.includes(`-N ${this.anchor}`)
      ? this.anchor
      : "FORWARD";
    const bridges = new Set(routed.map(({ egress }) => egress.sourceBridge));
    const update = [
      `:${ipv6} - [0:0]`,
      ...[...bridges].map((bridge) => `-A ${ipv6} -i ${bridge} -j DROP`),
      ...rules
        .filter(
          (rule) => rule.startsWith("-A ") && rule.endsWith(` -j ${ipv6}`),
        )
        .map((rule) => `-D ${rule.slice(3)}`),
      ...(routed.length ? [`-I ${anchor} 1 -j ${ipv6}`] : []),
    ];
    if (!this.restore("ip6tables-restore", update).ok) {
      throw new Error("Could not commit the ip6tables firewall rules.");
    }
    return !routed.length;
  }

  /**
   * Whether ip6tables failed because the host can't filter or forward IPv6 at all: the binary or the
   * kernel's IPv6 filter table is missing, or the kernel has no IPv6 addresses (IPv6 is off).
   */
  private ipv6Unavailable(error = "") {
    if (IPV6_FILTERING_MISSING.test(error)) return true;
    const addresses = this.runner.run("ip", ["-j", "-6", "address", "show"], {
      ignoreFailure: true,
    });
    if (!addresses.ok) return false;
    try {
      const parsed: unknown = JSON.parse(addresses.output || "[]");
      return Array.isArray(parsed) && parsed.length === 0;
    } catch {
      return false;
    }
  }

  private restore(
    binary: "iptables-restore" | "ip6tables-restore",
    rules: string[],
    ignoreFailure = false,
  ) {
    return this.runner.run(
      binary,
      ["--noflush", "--wait", IPTABLES_LOCK_WAIT],
      {
        ignoreFailure,
        input: ["*filter", ...rules, "COMMIT", ""].join("\n"),
      },
    );
  }
}

class NftablesAdapter implements FirewallAdapter {
  readonly name = "nftables";
  private readonly runner: ChangeTrackingRunner;
  private readonly routing: EgressRouting;

  constructor(
    runner: FirewallCommandRunner = defaultCommandRunner,
    private readonly names: RuleNames = ruleNames,
  ) {
    this.runner = new ChangeTrackingRunner(runner);
    this.routing = new EgressRouting(this.runner);
  }

  reconcile(
    policies: Map<string, FirewallPolicy>,
    { routingInstalled = true }: FirewallReconcileOptions = {},
  ) {
    this.runner.track(() =>
      this.install(policies, routingInstalled && this.names.routes),
    );
  }

  /**
   * An accept in this table can't override a drop in another base chain. Netavark doesn't isolate
   * networks, but Docker's nftables backend does, so routed traffic would never reach the egress
   * network there (it fails closed).
   */
  egressRoutingSupport(): EgressRoutingSupport {
    if (!this.names.routes) return noRouting;
    const tables = this.runner.run("nft", ["list", "tables"], {
      ignoreFailure: true,
    });
    if (/^table ip6? docker-bridges$/m.test(tables.output)) {
      return {
        supported: false,
        reason:
          "Docker's nftables firewall backend isolates networks from each other. Egress gateways need Docker's iptables backend or Podman.",
      };
    }
    return this.routing.support();
  }

  routingInPlace(policies: Map<string, FirewallPolicy>) {
    return !this.names.routes || this.routing.inPlace(policies.values());
  }

  private install(
    policies: Map<string, FirewallPolicy>,
    routingInstalled: boolean,
  ) {
    const { routing, names } = this;
    const routed = routedPolicies(policies.values());
    assertRoutes(names, routed);
    // Fail closed: routes that are no longer wanted go before their drop rules.
    const host =
      routed.length || routingInstalled
        ? routing.read(policies.values())
        : null;
    const routingAfterCleanup = host && routing.removeStale(host);

    // Accepting here ends only this table's chain; the engine's own chains still run after it.
    // Podman's netavark does not isolate networks from each other, so unlike the iptables
    // adapters a routed device needs no accept rule towards its egress bridge.
    const lines = [
      `table inet ${names.nftTable} {`,
      " chain forward {",
      "  type filter hook forward priority -1; policy accept;",
    ];
    for (const policy of startupFirst(policies)) {
      const source = policy.egress
        ? `ip saddr ${policy.containerIp} iifname "${policy.egress.sourceBridge}"`
        : `ip saddr ${policy.containerIp}`;
      if (policy.egress) {
        const { egressBridge, sourceBridge } = policy.egress;
        const leaving = `${source} oifname != "${egressBridge}"`;
        for (const protocol of DNS_PROTOCOLS) {
          lines.push(`  ${leaving} ${protocol} dport 53 drop`);
        }
        lines.push(
          `  ${leaving} ip daddr != { ${LOCAL_NETWORK_CIDRS.join(", ")} } drop`,
          `  iifname "${sourceBridge}" meta nfproto ipv6 drop`,
        );
      }
      if (!policy.enabled) continue;
      if (policy.allowCidrs.length) {
        lines.push(
          `  ${source} ip daddr { ${policy.allowCidrs.join(", ")} } accept`,
        );
      }
      if (policy.allowInternet) {
        for (const protocol of DNS_PROTOCOLS) {
          lines.push(`  ${source} ${protocol} dport 53 accept`);
        }
        lines.push(
          `  ${source} ip daddr { ${LOCAL_NETWORK_CIDRS.join(", ")} } reject`,
        );
      } else {
        lines.push(`  ${source} reject`);
      }
    }
    lines.push(" }");
    const hostBlocking = hostBlockingPolicies(policies);
    if (routed.length || hostBlocking.length) {
      lines.push(
        " chain input {",
        "  type filter hook input priority -1; policy accept;",
      );
      for (const { containerIp, egress } of routed) {
        for (const protocol of DNS_PROTOCOLS) {
          lines.push(
            `  ip saddr ${containerIp} iifname "${egress.sourceBridge}" ${protocol} dport 53 drop`,
          );
        }
      }
      for (const policy of hostBlocking) {
        const source = `ip saddr ${policy.containerIp}`;
        lines.push(
          `  ${source} ct state established,related ct direction reply accept`,
        );
        if (mayAskHostForDns(policy)) {
          for (const protocol of DNS_PROTOCOLS) {
            lines.push(`  ${source} ${protocol} dport 53 accept`);
          }
        }
        lines.push(`  ${source} drop`);
      }
      lines.push(" }");
    }
    lines.push("}");
    const exists = this.runner.run(
      "nft",
      ["list", "table", "inet", names.nftTable],
      {
        ignoreFailure: true,
      },
    ).ok;
    this.runner.run("nft", ["-f", "-"], {
      input: `${exists ? `delete table inet ${names.nftTable}\n` : ""}${lines.join("\n")}\n`,
    });

    if (routingAfterCleanup) routing.install(routingAfterCleanup);
  }
}

export const detectAdapter = (
  requested = "auto",
  runner: FirewallCommandRunner = defaultCommandRunner,
  namespace: string | null = null,
): FirewallAdapter => {
  const names = namespace === null ? ruleNames : ruleNamesIn(namespace);
  if (requested === "docker-iptables")
    return new IptablesAdapter("DOCKER-USER", runner, names);
  if (requested === "podman-iptables")
    return new IptablesAdapter("FORWARD", runner, names);
  if (requested === "nftables") return new NftablesAdapter(runner, names);
  if (requested !== "auto")
    throw new Error(`Unsupported firewall adapter: ${requested}`);
  // Wait for the xtables lock so a busy engine at boot does not select the wrong backend.
  const iptablesHas = (chain: string) =>
    runner.run("iptables", ["--wait", IPTABLES_LOCK_WAIT, "-S", chain], {
      ignoreFailure: true,
    }).ok;
  if (iptablesHas("DOCKER-USER"))
    return new IptablesAdapter("DOCKER-USER", runner, names);
  if (runner.run("nft", ["list", "tables"], { ignoreFailure: true }).ok)
    return new NftablesAdapter(runner, names);
  if (iptablesHas("FORWARD"))
    return new IptablesAdapter("FORWARD", runner, names);
  throw new Error("No supported host firewall backend was detected.");
};
