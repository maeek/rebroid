import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { firewallAgentSecretHeader } from "@rebroid/core/access/headers";
import { validatePolicy } from "@rebroid/core/firewall/policy";
import { detectAdapter, type FirewallCommandRunner } from "./firewall";
import { FirewallPolicyCommands, keepRoutingInPlace } from "./policy-commands";
import { FirewallPolicyStore } from "./policy-store";
import { createFirewallAgentServer } from "./server";

type Chains = Map<string, string[]>;

const BUILTIN_CHAINS = ["INPUT", "FORWARD", "OUTPUT"];

/** An iptables filter table that applies restore batches atomically, like iptables-restore. */
class FakeXtables {
  chains: Chains = new Map([
    ...BUILTIN_CHAINS.map((chain): [string, string[]] => [chain, []]),
    ["DOCKER-USER", []],
  ]);

  list(only?: string) {
    if (only !== undefined && !this.chains.has(only)) {
      throw new Error(`No chain ${only}.`);
    }
    const listed = (chain: string) => only === undefined || chain === only;
    const lines = [
      ...BUILTIN_CHAINS.filter(listed).map((chain) => `-P ${chain} ACCEPT`),
      ...[...this.chains.keys()]
        .filter((chain) => !BUILTIN_CHAINS.includes(chain) && listed(chain))
        .map((chain) => `-N ${chain}`),
    ];
    for (const [chain, rules] of this.chains) {
      if (!listed(chain)) continue;
      for (const rule of rules) lines.push(`-A ${chain} ${rule}`);
    }
    return `${lines.join("\n")}\n`;
  }

  restore(input: string) {
    const lines = input.trimEnd().split("\n");
    assert.equal(lines[0], "*filter");
    assert.equal(lines.at(-1), "COMMIT");
    const next: Chains = new Map(
      [...this.chains].map(([chain, rules]) => [chain, [...rules]]),
    );
    const chain = (name: string) => {
      const rules = next.get(name);
      if (!rules) throw new Error(`No chain ${name}.`);
      return rules;
    };
    const checkTarget = (rule: string) => {
      const target = / -j (\S+)$/.exec(rule)?.[1];
      if (target && !/^(ACCEPT|DROP|REJECT|RETURN)$/.test(target)) {
        chain(target);
      }
    };
    for (const line of lines.slice(1, -1)) {
      const declaration = /^:(\S+) - \[0:0\]$/.exec(line);
      if (declaration) {
        next.set(declaration[1], []);
        continue;
      }
      const [, operation, name, rest = ""] =
        /^(-[ADIFX]) (\S+)(?: (.*))?$/.exec(line) ?? [];
      if (operation === "-A") {
        checkTarget(rest);
        chain(name).push(rest);
      } else if (operation === "-I") {
        const rule = rest.replace(/^1 /, "");
        checkTarget(rule);
        chain(name).unshift(rule);
      } else if (operation === "-D") {
        const rules = chain(name);
        const index = rules.indexOf(rest);
        if (index < 0) throw new Error(`No rule ${line}.`);
        rules.splice(index, 1);
      } else if (operation === "-F") {
        chain(name).length = 0;
      } else if (operation === "-X") {
        chain(name);
        for (const rules of next.values()) {
          if (rules.some((rule) => rule.endsWith(` -j ${name}`))) {
            throw new Error(`Chain ${name} is in use.`);
          }
        }
        next.delete(name);
      } else {
        throw new Error(`Unsupported restore line ${line}.`);
      }
    }
    this.chains = next;
  }
}

interface FakeRule {
  priority: number;
  src: string;
  iif?: string;
  table: string;
  suppress_prefixlen?: number;
  protocol?: string;
}

interface FakeRoute {
  table: string;
  type?: string;
  dst: string;
  gateway?: string;
  dev?: string;
  metric?: number;
  protocol?: string;
}

/** The routing protocol ID the agent tags its rules and routes with. */
const AGENT_PROTOCOL = "210";

const routeIdentity = (route: FakeRoute) =>
  `${route.table}|${route.dst}|${route.metric ?? 0}`;

/**
 * The host commands the firewall agent runs. `ip -batch` applies lines one at a time and stops at
 * the first failure, like iproute2, so a failed batch leaves its earlier lines applied.
 */
class FakeHost implements FirewallCommandRunner {
  readonly ipv4 = new FakeXtables();
  readonly ipv6 = new FakeXtables();
  rules: FakeRule[] = [
    { priority: 0, src: "all", table: "local" },
    { priority: 32766, src: "all", table: "main" },
    { priority: 32767, src: "all", table: "default" },
  ];
  routes: FakeRoute[] = [
    { table: "main", dst: "default", gateway: "192.168.1.1", dev: "eth0" },
  ];
  links = new Set(["lo", "eth0", "rbeg0", "rbeg1", "br-device1", "br-device2"]);
  nftRuleset: string | null = null;
  /** Other nftables tables, such as the engine's. */
  nftTables: string[] = [];
  /** Host mutations in the order they were made. */
  readonly changes: string[] = [];
  failWhen: (binary: string, args: string[], input: string) => boolean = () =>
    false;
  /** Every command run, as `binary args`. */
  readonly commands: string[] = [];
  /** What ip6tables answers instead of listing, when it can't. */
  ip6tablesError: string | null = null;
  /** Whether the kernel has IPv6; without it nothing has an IPv6 address. */
  kernelIpv6 = true;
  /** Overrides an `ip -j` listing's output, keyed by its arguments. */
  ipOutput = new Map<string, string>();

  run(
    binary: string,
    args: string[],
    options: { ignoreFailure?: boolean; input?: string } = {},
  ) {
    this.commands.push([binary, ...args].join(" "));
    try {
      if (this.failWhen(binary, args, options.input ?? "")) {
        throw new Error(`${binary} failed`);
      }
      if (binary === "ip6tables" && this.ip6tablesError !== null) {
        throw new Error(this.ip6tablesError);
      }
      return { ok: true, output: this.execute(binary, args, options.input) };
    } catch (error) {
      if (options.ignoreFailure) {
        return { ok: false, output: "", error: (error as Error).message };
      }
      throw error;
    }
  }

  private execute(binary: string, args: string[], input = "") {
    const command = args.filter((arg) => arg !== "--wait" && arg !== "5");
    switch (binary) {
      case "iptables":
      case "ip6tables":
        assert.equal(command[0], "-S");
        return (binary === "iptables" ? this.ipv4 : this.ipv6).list(command[1]);
      case "iptables-restore":
      case "ip6tables-restore":
        assert.deepEqual(command, ["--noflush"]);
        (binary === "iptables-restore" ? this.ipv4 : this.ipv6).restore(input);
        this.changes.push(binary);
        return "";
      case "ip":
        return this.ip(args, input);
      case "sysctl":
        // /proc/sys is read-only in the agent's container.
        throw new Error("sysctl: Read-only file system");
      case "nft":
        return this.nft(args, input);
      default:
        throw new Error(`Unexpected command ${binary}.`);
    }
  }

  private ip(args: string[], input: string) {
    const override = this.ipOutput.get(args.join(" "));
    if (override !== undefined) return override;
    if (args.join(" ") === "-j -6 address show") {
      return JSON.stringify(
        this.kernelIpv6
          ? [{ ifname: "lo", addr_info: [{ family: "inet6", local: "::1" }] }]
          : [],
      );
    }
    if (args.join(" ") === "-j link show") {
      return JSON.stringify([...this.links].map((ifname) => ({ ifname })));
    }
    if (args.join(" ") === "-j -4 rule show") {
      return JSON.stringify(this.rules);
    }
    if (args.join(" ") === "-j -4 route show table all") {
      return JSON.stringify(
        this.routes.map(({ table, ...route }) => ({
          ...route,
          ...(table === "main" ? {} : { table }),
        })),
      );
    }
    assert.deepEqual(args, ["-batch", "-"]);
    for (const line of input.trimEnd().split("\n")) {
      this.changes.push(`ip ${line}`);
      this.ipLine(line);
    }
    return "";
  }

  private ipLine(line: string) {
    const words = line.split(" ");
    const option = (name: string) => {
      const index = words.indexOf(name);
      return index < 0 ? undefined : words[index + 1];
    };
    const [object, action] = words;
    if (object === "rule") {
      const priority = Number(option("priority"));
      const src = option("from") ?? "all";
      const table = option("lookup") ?? "main";
      const iif = option("iif");
      const protocol = option("protocol");
      if (action === "add") {
        const suppress = option("suppress_prefixlength");
        const rule: FakeRule = {
          priority,
          src,
          ...(iif ? { iif } : {}),
          table,
          ...(suppress ? { suppress_prefixlen: Number(suppress) } : {}),
          ...(protocol ? { protocol } : {}),
        };
        if (
          this.rules.some(
            (existing) => JSON.stringify(existing) === JSON.stringify(rule),
          )
        ) {
          throw new Error("RTNETLINK answers: File exists");
        }
        this.rules.push(rule);
        this.rules.sort((left, right) => left.priority - right.priority);
        return;
      }
      assert.equal(action, "del");
      const index = this.rules.findIndex(
        (rule) =>
          rule.priority === priority &&
          (!option("from") || rule.src === src) &&
          (!iif || rule.iif === iif) &&
          (!option("lookup") || rule.table === table) &&
          (!protocol || rule.protocol === protocol),
      );
      if (index < 0) throw new Error("RTNETLINK answers: No such file");
      this.rules.splice(index, 1);
      return;
    }
    assert.equal(object, "route");
    const table = option("table");
    assert.ok(table);
    const protocol = option("proto");
    if (action === "flush") {
      this.routes = this.routes.filter(
        (route) =>
          route.table !== table || (protocol && route.protocol !== protocol),
      );
      return;
    }
    const typed = words[2] === "unreachable";
    const metric = option("metric");
    const route: FakeRoute = {
      table,
      ...(typed ? { type: "unreachable" } : {}),
      dst: words[typed ? 3 : 2],
      ...(option("via") ? { gateway: option("via") } : {}),
      ...(option("dev") ? { dev: option("dev") } : {}),
      ...(metric ? { metric: Number(metric) } : {}),
      ...(protocol ? { protocol } : {}),
    };
    const index = this.routes.findIndex(
      (existing) =>
        routeIdentity(existing) === routeIdentity(route) &&
        (action !== "del" || !protocol || existing.protocol === protocol),
    );
    if (route.dev && !this.links.has(route.dev)) {
      throw new Error(`Cannot find device "${route.dev}"`);
    }
    if (action === "replace") {
      if (index < 0) this.routes.push(route);
      else this.routes[index] = route;
      return;
    }
    assert.equal(action, "del");
    if (index < 0) throw new Error("RTNETLINK answers: No such process");
    this.routes.splice(index, 1);
  }

  private nft(args: string[], input: string) {
    if (args.join(" ") === "list tables") {
      return [
        ...this.nftTables,
        ...(this.nftRuleset === null ? [] : ["inet rebroid_fw"]),
      ]
        .map((table) => `table ${table}\n`)
        .join("");
    }
    if (args[0] === "list") {
      if (this.nftRuleset === null) throw new Error("No such table.");
      return this.nftRuleset;
    }
    assert.deepEqual(args, ["-f", "-"]);
    this.nftRuleset = input.replace(/^delete table inet rebroid_fw\n/, "");
    this.changes.push("nft");
    return "";
  }

  /** Rules in the agent's priority range that it tagged as its own. */
  ownedRules() {
    return this.rules.filter(
      (rule) =>
        rule.priority >= 15200 &&
        rule.priority <= 15299 &&
        rule.protocol === AGENT_PROTOCOL,
    );
  }

  /** Routes in the agent's tables that it tagged as its own. */
  ownedRoutes() {
    return this.routes.filter(
      (route) =>
        /^52\d{3}$/.test(route.table) && route.protocol === AGENT_PROTOCOL,
    );
  }

  /** Commands that read or change policy routing or the IPv6 filter table. */
  routingCommands() {
    return this.commands.filter((command) => /^(ip |ip6tables)/.test(command));
  }

  /** Deletes an interface; the kernel deletes the routes through it. */
  removeLink(name: string) {
    this.links.delete(name);
    this.routes = this.routes.filter((route) => route.dev !== name);
  }
}

const policyBody = (
  egress: Record<string, unknown> = {},
  fields: Record<string, unknown> = {},
) => ({
  containerId: "container-1",
  containerIp: "172.18.0.2",
  allowCidrs: [],
  allowInternet: true,
  generation: 1,
  egress: {
    gatewayIp: "172.30.0.2",
    egressBridge: "rbeg0",
    sourceBridge: "br-device1",
    table: 52000,
    ...egress,
  },
  ...fields,
});

function startAgent(
  context: TestContext,
  host: FakeHost,
  adapterName = "docker-iptables",
  seed?: (statePath: string) => void,
) {
  const directory = mkdtempSync(join(tmpdir(), "rebroid-firewall-egress-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const statePath = join(directory, "policies.json");
  seed?.(statePath);
  const recovery = FirewallPolicyCommands.restore(
    new FirewallPolicyStore(statePath),
    () => detectAdapter(adapterName, host),
  );
  const server = createFirewallAgentServer({
    getSecret: () => "secret",
    recovery,
  });
  const send = (method: string, url: string, body?: unknown) =>
    new Promise<{ status: number; body: unknown }>((resolve) => {
      const request = Object.assign(new PassThrough(), {
        method,
        url,
        headers: { [firewallAgentSecretHeader]: "secret" },
      });
      let status = 0;
      server.emit("request", request, {
        writeHead(code: number) {
          status = code;
        },
        end(payload: string) {
          resolve({ status, body: JSON.parse(payload) });
        },
      });
      request.end(body === undefined ? undefined : JSON.stringify(body));
    });
  return { recovery, send };
}

const DEVICE_1_RULES = [
  {
    priority: 15200,
    src: "172.18.0.2",
    iif: "br-device1",
    table: "main",
    suppress_prefixlen: 0,
    protocol: AGENT_PROTOCOL,
  },
  {
    priority: 15201,
    src: "172.18.0.2",
    iif: "br-device1",
    table: "52000",
    protocol: AGENT_PROTOCOL,
  },
];
const GATEWAY_0_ROUTES = [
  {
    table: "52000",
    dst: "default",
    gateway: "172.30.0.2",
    dev: "rbeg0",
    protocol: AGENT_PROTOCOL,
  },
  {
    table: "52000",
    type: "unreachable",
    dst: "default",
    metric: 4278198272,
    protocol: AGENT_PROTOCOL,
  },
];

test("an egress policy installs policy routing behind fail-closed forwarding rules", async (context) => {
  const host = new FakeHost();
  const { send } = startAgent(context, host);

  assert.equal(
    (await send("PUT", "/v1/policies/app-1", policyBody())).status,
    200,
  );

  assert.deepEqual(host.ownedRules(), DEVICE_1_RULES);
  assert.deepEqual(host.ownedRoutes(), GATEWAY_0_ROUTES);
  assert.deepEqual(host.ipv4.chains.get("RB_EG_APP1"), [
    "! -o rbeg0 -p udp --dport 53 -j DROP",
    "! -o rbeg0 -p tcp --dport 53 -j DROP",
    "-o rbeg0 -j RETURN",
    "-d 0.0.0.0/8 -j RETURN",
    "-d 10.0.0.0/8 -j RETURN",
    "-d 100.64.0.0/10 -j RETURN",
    "-d 169.254.0.0/16 -j RETURN",
    "-d 172.16.0.0/12 -j RETURN",
    "-d 192.168.0.0/16 -j RETURN",
    "-d 224.0.0.0/4 -j RETURN",
    "-d 240.0.0.0/4 -j RETURN",
    "-j DROP",
  ]);
  assert.deepEqual(host.ipv4.chains.get("REBROID_FW"), [
    "-s 172.18.0.2 -i br-device1 -j RB_EG_APP1",
    "-s 172.18.0.2 -i br-device1 -j RB_APP_APP1",
    "-s 172.18.0.2 -i br-device1 -o rbeg0 -j ACCEPT",
    "-d 172.18.0.2 -i rbeg0 -o br-device1 -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT",
  ]);
  assert.deepEqual(host.ipv4.chains.get("DOCKER-USER"), ["-j REBROID_FW"]);
  assert.deepEqual(host.ipv4.chains.get("REBROID_FW_IN"), [
    "-s 172.18.0.2 -i br-device1 -p udp --dport 53 -j DROP",
    "-s 172.18.0.2 -i br-device1 -p tcp --dport 53 -j DROP",
  ]);
  assert.deepEqual(host.ipv4.chains.get("INPUT"), ["-j REBROID_FW_IN"]);
  assert.deepEqual(host.ipv6.chains.get("REBROID_FW6"), [
    "-i br-device1 -j DROP",
  ]);
  assert.deepEqual(host.ipv6.chains.get("DOCKER-USER"), ["-j REBROID_FW6"]);
});

test("drop rules are committed before routes are added, and routes are removed first", async (context) => {
  const host = new FakeHost();
  const { send } = startAgent(context, host);
  host.changes.length = 0;

  await send("PUT", "/v1/policies/app-1", policyBody());
  const installed = host.changes.splice(0);
  const firstRoute = installed.findIndex((change) => change.startsWith("ip "));
  assert.ok(firstRoute > 0);
  assert.deepEqual(installed.slice(0, firstRoute), [
    "iptables-restore",
    "ip6tables-restore",
  ]);

  assert.equal(
    (
      await send(
        "DELETE",
        "/v1/policies/app-1?containerId=container-1&generation=2",
      )
    ).status,
    200,
  );
  const removed = host.changes.splice(0);
  const firstDrop = removed.indexOf("iptables-restore");
  assert.ok(firstDrop > 0);
  assert.ok(
    removed.slice(0, firstDrop).every((change) => change.startsWith("ip ")),
  );
  assert.deepEqual(host.ownedRules(), []);
  assert.deepEqual(host.ownedRoutes(), []);
  assert.equal(host.ipv4.chains.has("RB_EG_APP1"), false);
  assert.equal(host.ipv4.chains.has("REBROID_FW_IN"), false);
  assert.deepEqual(host.ipv4.chains.get("INPUT"), []);
  assert.equal(host.ipv6.chains.has("REBROID_FW6"), false);
  assert.deepEqual(host.ipv6.chains.get("DOCKER-USER"), []);
});

test("a failed commit reinstalls the previously committed routes and rules", async (context) => {
  const host = new FakeHost();
  const { send } = startAgent(context, host);
  await send("PUT", "/v1/policies/app-1", policyBody());
  const committedRules = structuredClone(host.rules);
  const committedRoutes = structuredClone(host.routes);
  const committedChains = structuredClone(host.ipv4.chains);

  context.mock.method(process.stderr, "write", () => true);
  // The old gateway's route is gone and the drop rules are replaced before the new route fails.
  host.failWhen = (binary, _args, input) =>
    binary === "ip" && input.includes("table 52001");
  const reply = await send(
    "PUT",
    "/v1/policies/app-1",
    policyBody(
      { gatewayIp: "172.31.0.2", egressBridge: "rbeg1", table: 52001 },
      { generation: 2 },
    ),
  );

  assert.equal(reply.status, 500);
  assert.deepEqual(host.rules, committedRules);
  assert.deepEqual(host.routes, committedRoutes);
  assert.deepEqual(host.ipv4.chains, committedChains);
});

test("stale rules and routes the agent tagged are removed and others are left alone", async (context) => {
  const host = new FakeHost();
  const foreignRule = { priority: 100, src: "10.9.9.9", table: "100" };
  const foreignRoute = { table: "100", dst: "default", dev: "wg0" };
  // Another tool's entries inside the agent's ranges are not the agent's to remove.
  const untaggedRule = {
    priority: 15250,
    src: "10.9.9.8",
    iif: "br-other",
    table: "52006",
  };
  const untaggedRoute = { table: "52006", dst: "default", dev: "wg1" };
  host.rules.push(
    foreignRule,
    untaggedRule,
    {
      priority: 15250,
      src: "10.9.9.9",
      iif: "br-old",
      table: "52005",
      protocol: AGENT_PROTOCOL,
    },
    { ...DEVICE_1_RULES[1], table: "52007" },
  );
  host.routes.push(
    foreignRoute,
    untaggedRoute,
    {
      table: "52005",
      dst: "default",
      gateway: "172.31.0.2",
      dev: "rbeg5",
      protocol: AGENT_PROTOCOL,
    },
    {
      table: "52000",
      dst: "10.0.0.0/8",
      dev: "eth0",
      protocol: AGENT_PROTOCOL,
    },
  );
  const { send } = startAgent(context, host);

  assert.equal(
    (
      await send("PUT", "/v1/reconcile", {
        startedAt: 5,
        policies: [{ applicationId: "app-1", ...policyBody() }],
      })
    ).status,
    200,
  );

  assert.deepEqual(host.ownedRules(), DEVICE_1_RULES);
  assert.deepEqual(host.ownedRoutes(), GATEWAY_0_ROUTES);
  assert.ok(host.rules.some((rule) => rule.priority === 100));
  assert.ok(host.rules.some((rule) => rule.table === "local"));
  assert.ok(host.rules.includes(untaggedRule));
  assert.ok(host.routes.includes(foreignRoute));
  assert.ok(host.routes.includes(untaggedRoute));
});

/** The read-only probes behind `/v1/health`'s egress routing support, run at startup and every check. */
const notSupportProbe = (command: string) =>
  command !== "ip -j -4 rule show" &&
  command !== "ip6tables --wait 5 -S FORWARD";

test("without routed policies the agent leaves policy routing and IPv6 unread", async (context) => {
  const host = new FakeHost();
  const { recovery, send } = startAgent(context, host);
  let check = () => {};
  keepRoutingInPlace(() => recovery, {
    schedule: (run) => {
      check = run;
    },
  });

  assert.equal(
    (
      await send("PUT", "/v1/policies/app-1", {
        ...policyBody(),
        egress: undefined,
      })
    ).status,
    200,
  );
  check();

  // Only the egress support probes run; nothing lists routes or the IPv6 filter table.
  assert.deepEqual(host.routingCommands().filter(notSupportProbe), []);
});

test("routing removed from the policies is cleaned up once and then left unread", async (context) => {
  const host = new FakeHost();
  const { send } = startAgent(context, host);
  await send("PUT", "/v1/policies/app-1", policyBody());

  assert.equal(
    (
      await send(
        "DELETE",
        "/v1/policies/app-1?containerId=container-1&generation=2",
      )
    ).status,
    200,
  );
  assert.deepEqual(host.ownedRules(), []);
  assert.equal(host.ipv6.chains.has("REBROID_FW6"), false);

  host.commands.length = 0;
  await send("PUT", "/v1/policies/app-2", {
    ...policyBody({}, { containerId: "container-2", generation: 3 }),
    egress: undefined,
  });
  assert.deepEqual(host.routingCommands().filter(notSupportProbe), []);
});

test("routing the saved state says was installed is cleaned up at startup", (context) => {
  const host = new FakeHost();
  host.rules.push(...DEVICE_1_RULES);
  host.routes.push(...GATEWAY_0_ROUTES);
  host.ipv6.chains.set("REBROID_FW6", ["-i br-device1 -j DROP"]);
  host.ipv6.chains.set("DOCKER-USER", ["-j REBROID_FW6"]);

  const { recovery } = startAgent(context, host, "docker-iptables", (path) =>
    writeFileSync(
      path,
      JSON.stringify({
        policies: [],
        removals: [],
        revisions: [],
        lastReconciledAt: null,
        egressRoutingInstalled: true,
      }),
    ),
  );

  assert.ok(recovery.commands);
  assert.deepEqual(host.ownedRules(), []);
  assert.deepEqual(host.ownedRoutes(), []);
  assert.equal(host.ipv6.chains.has("REBROID_FW6"), false);
});

test("an optional routing listing that can't be parsed counts as unavailable", (context) => {
  const host = new FakeHost();
  host.ipOutput.set("-j -4 rule show", 'Object "rule" is unknown');

  const { recovery } = startAgent(context, host, "docker-iptables", (path) =>
    writeFileSync(
      path,
      JSON.stringify({
        policies: [],
        removals: [],
        revisions: [],
        lastReconciledAt: null,
        egressRoutingInstalled: true,
      }),
    ),
  );

  assert.ok(recovery.commands);
});

test("hosts without IPv6 route devices with nothing to drop", async (context) => {
  for (const setup of [
    (host: FakeHost) => {
      host.ip6tablesError =
        "ip6tables v1.8.10 (legacy): can't initialize ip6tables table `filter': Address family not supported by protocol";
    },
    (host: FakeHost) => {
      host.ip6tablesError = "spawnSync ip6tables ENOENT";
    },
    (host: FakeHost) => {
      host.kernelIpv6 = false;
      host.ip6tablesError = "ip6tables failed";
    },
  ]) {
    const host = new FakeHost();
    setup(host);
    const { send } = startAgent(context, host);

    assert.deepEqual(
      ((await send("GET", "/v1/health")).body as { egressRouting: unknown })
        .egressRouting,
      { supported: true, reason: null },
    );
    assert.equal(
      (await send("PUT", "/v1/policies/app-1", policyBody())).status,
      200,
    );
    assert.deepEqual(host.ownedRules(), DEVICE_1_RULES);
    assert.equal(host.ipv6.chains.has("REBROID_FW6"), false);
  }
});

test("hosts with IPv6 whose ip6tables can't be read can't route devices", async (context) => {
  const host = new FakeHost();
  context.mock.method(process.stderr, "write", () => true);
  host.ip6tablesError =
    "Another app is currently holding the xtables lock. Stopped waiting after 5s.";
  const { send } = startAgent(context, host);

  assert.deepEqual(
    ((await send("GET", "/v1/health")).body as { egressRouting: unknown })
      .egressRouting,
    {
      supported: false,
      reason:
        "The firewall agent can't read the host's ip6tables rules, so it can't block IPv6 from routed devices.",
    },
  );
  assert.equal(
    (await send("PUT", "/v1/policies/app-1", policyBody())).status,
    500,
  );
  assert.deepEqual(host.ownedRules(), []);
});

test("startup recovery reinstalls routes from the saved policies", (context) => {
  const host = new FakeHost();
  const policy = validatePolicy("app-1", policyBody());
  const { recovery } = startAgent(context, host, "docker-iptables", (path) =>
    writeFileSync(
      path,
      JSON.stringify({
        policies: [policy],
        removals: [],
        revisions: [],
        lastReconciledAt: null,
      }),
    ),
  );

  assert.ok(recovery.commands);
  assert.deepEqual(host.ownedRules(), DEVICE_1_RULES);
  assert.deepEqual(host.ownedRoutes(), GATEWAY_0_ROUTES);
  assert.ok(host.ipv4.chains.has("RB_EG_APP1"));
});

test("an unrestricted routed policy installs only routing and its fail-closed rules", async (context) => {
  const host = new FakeHost();
  const { send } = startAgent(context, host);

  await send(
    "PUT",
    "/v1/policies/app-1",
    policyBody({}, { enabled: false, allowInternet: false }),
  );

  assert.deepEqual(host.ownedRules(), DEVICE_1_RULES);
  assert.deepEqual(host.ownedRoutes(), GATEWAY_0_ROUTES);
  assert.equal(host.ipv4.chains.has("RB_APP_APP1"), false);
  assert.deepEqual(host.ipv4.chains.get("REBROID_FW"), [
    "-s 172.18.0.2 -i br-device1 -j RB_EG_APP1",
    "-s 172.18.0.2 -i br-device1 -o rbeg0 -j ACCEPT",
    "-d 172.18.0.2 -i rbeg0 -o br-device1 -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT",
  ]);
});

test("applying a policy whose gateway table conflicts with a held policy is rejected", async (context) => {
  const host = new FakeHost();
  const { send } = startAgent(context, host);
  await send("PUT", "/v1/policies/app-1", policyBody());
  const changes = host.changes.length;

  const reply = await send(
    "PUT",
    "/v1/policies/app-2",
    policyBody(
      { gatewayIp: "172.30.0.9", sourceBridge: "br-device2" },
      { containerId: "container-2", containerIp: "172.19.0.2" },
    ),
  );

  assert.deepEqual(reply, {
    status: 400,
    body: { message: "Conflicting egress route." },
  });
  assert.equal(host.changes.length, changes);

  // The device's own replacement may move it to another gateway.
  assert.equal(
    (
      await send(
        "PUT",
        "/v1/policies/app-1",
        policyBody(
          { gatewayIp: "172.31.0.2", egressBridge: "rbeg1", table: 52001 },
          { generation: 2 },
        ),
      )
    ).status,
    200,
  );
  assert.deepEqual(
    host.ownedRules().map((rule) => rule.table),
    ["main", "52001"],
  );
  assert.deepEqual(
    host.ownedRoutes().map((route) => route.table),
    ["52001", "52001"],
  );
});

test("the nftables adapter routes devices behind the same fail-closed rules", async (context) => {
  const host = new FakeHost();
  const { send } = startAgent(context, host, "nftables");

  await send("PUT", "/v1/policies/app-1", policyBody());

  assert.deepEqual(host.ownedRules(), DEVICE_1_RULES);
  assert.deepEqual(host.ownedRoutes(), GATEWAY_0_ROUTES);
  assert.ok(
    host.changes.indexOf("nft") <
      host.changes.findIndex((change) => change.startsWith("ip ")),
  );
  assert.deepEqual(host.nftRuleset?.trimEnd().split("\n"), [
    "table inet rebroid_fw {",
    " chain forward {",
    "  type filter hook forward priority -1; policy accept;",
    '  ip saddr 172.18.0.2 iifname "br-device1" oifname != "rbeg0" udp dport 53 drop',
    '  ip saddr 172.18.0.2 iifname "br-device1" oifname != "rbeg0" tcp dport 53 drop',
    '  ip saddr 172.18.0.2 iifname "br-device1" oifname != "rbeg0" ip daddr != { 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16, 224.0.0.0/4, 240.0.0.0/4 } drop',
    '  iifname "br-device1" meta nfproto ipv6 drop',
    '  ip saddr 172.18.0.2 iifname "br-device1" udp dport 53 accept',
    '  ip saddr 172.18.0.2 iifname "br-device1" tcp dport 53 accept',
    '  ip saddr 172.18.0.2 iifname "br-device1" ip daddr { 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16, 224.0.0.0/4, 240.0.0.0/4 } reject',
    " }",
    " chain input {",
    "  type filter hook input priority -1; policy accept;",
    '  ip saddr 172.18.0.2 iifname "br-device1" udp dport 53 drop',
    '  ip saddr 172.18.0.2 iifname "br-device1" tcp dport 53 drop',
    " }",
    "}",
  ]);
});

test("a missing egress bridge leaves its devices fail closed without failing the commit", async (context) => {
  const host = new FakeHost();
  const { send } = startAgent(context, host);
  const warn = context.mock.method(process.stderr, "write", () => true);
  host.removeLink("rbeg0");

  assert.equal(
    (
      await send("PUT", "/v1/reconcile", {
        startedAt: 5,
        policies: [
          { applicationId: "app-1", ...policyBody() },
          {
            applicationId: "app-2",
            ...policyBody(
              {
                gatewayIp: "172.31.0.2",
                egressBridge: "rbeg1",
                sourceBridge: "br-device2",
                table: 52001,
              },
              { containerId: "container-2", containerIp: "172.19.0.2" },
            ),
          },
        ],
      })
    ).status,
    200,
  );

  // The missing gateway's table answers unreachable; the other gateway routes as usual.
  assert.deepEqual(host.ownedRoutes(), [
    GATEWAY_0_ROUTES[1],
    {
      ...GATEWAY_0_ROUTES[0],
      gateway: "172.31.0.2",
      dev: "rbeg1",
      table: "52001",
    },
    { ...GATEWAY_0_ROUTES[1], table: "52001" },
  ]);
  assert.deepEqual(
    host.ownedRules().map(({ src, table }) => `${src} ${table}`),
    [
      "172.18.0.2 main",
      "172.19.0.2 main",
      "172.18.0.2 52000",
      "172.19.0.2 52001",
    ],
  );
  assert.ok(host.ipv4.chains.has("RB_EG_APP1"));
  const warning = JSON.parse(
    String(warn.mock.calls[0]?.arguments[0]),
  ) as Record<string, unknown>;
  assert.equal(warning.level, 40);
  assert.equal(warning.service, "firewall-agent");
  assert.equal(warning.bridge, "rbeg0");

  // Re-applying once the engine re-creates the network restores the route.
  host.links.add("rbeg0");
  assert.equal(
    (await send("PUT", "/v1/policies/app-1", policyBody({}, { generation: 5 })))
      .status,
    200,
  );
  assert.deepEqual(
    host
      .ownedRoutes()
      .filter((route) => route.table === "52000")
      .sort((left) => (left.type ? 1 : -1)),
    GATEWAY_0_ROUTES,
  );
});

test("health reports whether egress routing works with the host's firewall backend", async (context) => {
  const supported = { supported: true, reason: null };
  const health = async (host: FakeHost, adapterName: string) =>
    (
      (await startAgent(context, host, adapterName).send("GET", "/v1/health"))
        .body as { egressRouting: unknown }
    ).egressRouting;

  assert.deepEqual(await health(new FakeHost(), "docker-iptables"), supported);
  assert.deepEqual(await health(new FakeHost(), "podman-iptables"), supported);

  const netavark = new FakeHost();
  netavark.nftTables = ["inet netavark"];
  assert.deepEqual(await health(netavark, "nftables"), supported);

  // Docker's nftables backend isolates networks in base chains an accept here can't override.
  const dockerNftables = new FakeHost();
  dockerNftables.nftTables = ["ip docker-bridges", "ip6 docker-bridges"];
  assert.deepEqual(await health(dockerNftables, "nftables"), {
    supported: false,
    reason:
      "Docker's nftables firewall backend isolates networks from each other. Egress gateways need Docker's iptables backend or Podman.",
  });

  const busybox = new FakeHost();
  busybox.failWhen = (binary, args) => binary === "ip" && args[0] === "-j";
  assert.deepEqual(await health(busybox, "docker-iptables"), {
    supported: false,
    reason:
      "The firewall agent can't manage policy routing (iproute2 is missing).",
  });
});

test("the periodic routing check restores rules and routes that something else changed", async (context) => {
  const host = new FakeHost();
  const { recovery, send } = startAgent(context, host);
  context.mock.method(process.stderr, "write", () => true);
  host.removeLink("rbeg0");
  await send("PUT", "/v1/policies/app-1", policyBody());
  let check = () => {};
  const intervals: number[] = [];
  let restored = 0;
  const failures: unknown[] = [];
  keepRoutingInPlace(() => recovery, {
    schedule: (run, delayMs) => {
      check = run;
      intervals.push(delayMs);
    },
    onRestored: () => restored++,
    onFailure: (error) => failures.push(error),
  });
  assert.deepEqual(intervals, [30_000]);

  // Nothing changed: the check only reads.
  host.changes.length = 0;
  check();
  assert.deepEqual(host.changes, []);
  assert.equal(restored, 0);

  // The engine re-created the egress network: the route via the gateway comes back.
  host.links.add("rbeg0");
  check();
  assert.equal(restored, 1);
  assert.deepEqual(
    host.ownedRoutes().sort((left) => (left.type ? 1 : -1)),
    GATEWAY_0_ROUTES,
  );

  // Another tool's rule in the owned range is left alone and changes nothing.
  const untagged = { priority: 15299, src: "10.9.9.9", table: "52999" };
  host.rules.push(untagged);
  host.changes.length = 0;
  check();
  assert.equal(restored, 1);
  assert.deepEqual(host.changes, []);

  // A network manager removed the agent's rules and a stray one of its own was left behind.
  host.rules = host.rules.filter((rule) => rule.priority !== 15201);
  host.rules.push({ ...untagged, src: "10.9.9.7", protocol: AGENT_PROTOCOL });
  check();
  assert.equal(restored, 2);
  assert.deepEqual(host.ownedRules(), DEVICE_1_RULES);
  assert.ok(host.rules.includes(untagged));
  assert.deepEqual(failures, []);

  // A failed restore is reported and retried at the next check.
  host.rules = host.rules.filter((rule) => rule.priority !== 15201);
  host.failWhen = (binary) => binary === "iptables";
  check();
  assert.equal(failures.length, 1);
  host.failWhen = () => false;
  check();
  assert.equal(restored, 3);
  assert.deepEqual(host.ownedRules(), DEVICE_1_RULES);
});

test("applying a routed policy reads the host's routing once", async (context) => {
  const host = new FakeHost();
  const { send } = startAgent(context, host);
  await send("PUT", "/v1/policies/app-1", policyBody());

  host.commands.length = 0;
  await send(
    "PUT",
    "/v1/policies/app-2",
    policyBody(
      { sourceBridge: "br-device2" },
      { containerId: "container-2", containerIp: "172.19.0.2", generation: 2 },
    ),
  );

  // The gateway's route proves its bridge exists, so interfaces aren't listed.
  assert.deepEqual(host.commands, [
    "ip -j -4 rule show",
    "ip -j -4 route show table all",
    "iptables --wait 5 -S",
    "iptables-restore --noflush --wait 5",
    "ip6tables --wait 5 -S",
    "ip6tables-restore --noflush --wait 5",
    "ip -batch -",
  ]);
  assert.equal(host.ownedRules().length, 4);
});

test("the periodic routing check only lists rules and routes when nothing changed", async (context) => {
  const host = new FakeHost();
  const { recovery, send } = startAgent(context, host);
  await send("PUT", "/v1/policies/app-1", policyBody());
  const { commands } = recovery;
  assert.ok(commands);

  host.commands.length = 0;
  assert.equal(commands.checkRouting(), "unchanged");
  assert.deepEqual(host.commands, [
    "ip -j -4 rule show",
    "ip -j -4 route show table all",
  ]);
});

test("the periodic check without routing spawns nothing and re-probes support every few minutes", (context) => {
  const host = new FakeHost();
  const { recovery } = startAgent(context, host);
  const { commands } = recovery;
  assert.ok(commands);
  const start = Date.now();

  host.commands.length = 0;
  assert.equal(commands.checkRouting(start + 30_000), "unchanged");
  assert.deepEqual(host.commands, []);

  // A host that loses iproute2 support shows it in health after the next probe.
  host.failWhen = (binary, args) => binary === "ip" && args[0] === "-j";
  commands.checkRouting(start + 5 * 60_000 + 1);
  assert.equal(commands.egressRouting.supported, false);

  // An unsupported host is probed at every check, so a fix shows up quickly.
  host.failWhen = () => false;
  commands.checkRouting(start + 5 * 60_000 + 30_001);
  assert.equal(commands.egressRouting.supported, true);
});
