import { type TestContext } from "vitest";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { firewallAgentSecretHeader } from "@rebroid/core/access/headers";
import { detectAdapter, type FirewallCommandRunner } from "../firewall";
import { FirewallPolicyCommands } from "../policy-commands";
import { FirewallPolicyStore } from "../policy-store";
import { createFirewallAgentServer } from "../server";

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
export const AGENT_PROTOCOL = "210";

const routeIdentity = (route: FakeRoute) =>
  `${route.table}|${route.dst}|${route.metric ?? 0}`;

/**
 * The host commands the firewall agent runs. `ip -batch` applies lines one at a time and stops at
 * the first failure, like iproute2, so a failed batch leaves its earlier lines applied.
 */
export class FakeHost implements FirewallCommandRunner {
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

/** The agent's server on a fake host, with its state in a temporary directory. */
export function startAgent(
  context: TestContext,
  host: FakeHost,
  adapterName = "docker-iptables",
  seed?: (statePath: string) => void,
) {
  const directory = mkdtempSync(join(tmpdir(), "rebroid-firewall-egress-"));
  context.onTestFinished(() =>
    rmSync(directory, { recursive: true, force: true }),
  );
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
