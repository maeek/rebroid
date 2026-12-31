import { test } from "vitest";
import assert from "node:assert/strict";
import {
  validatePolicy,
  type FirewallPolicy,
} from "@rebroid/core/firewall/policy";
import {
  detectAdapter,
  IptablesAdapter,
  type FirewallCommandRunner,
} from "./firewall";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FirewallPolicyCommands } from "./policy-commands";
import { FirewallPolicyStore } from "./policy-store";

test("a failed iptables restore leaves the previously committed rules alone", () => {
  const previous = "-A DOCKER-USER -j REBROID_FW\n-A REBROID_FW -j REJECT\n";
  const calls: string[] = [];
  let installed = previous;
  const runner: FirewallCommandRunner = {
    run(binary, args, options) {
      calls.push(binary);
      if (binary === "ip" && args.includes("show")) {
        return { ok: true, output: "[]" };
      }
      if (binary === "iptables" && args.includes("-S")) {
        return { ok: true, output: installed };
      }
      if (binary === "iptables-restore") {
        assert.match(options?.input ?? "", /\nCOMMIT\n$/);
        throw new Error("restore rejected");
      }
      installed = "";
      throw new Error("unexpected standalone mutation");
    },
  };
  const adapter = new IptablesAdapter("DOCKER-USER", runner);
  const policy = validatePolicy("app-1", {
    containerId: "container-1",
    containerIp: "172.18.0.2",
    allowCidrs: ["10.0.0.0/8"],
    generation: 1,
  });

  assert.throws(
    () => adapter.reconcile(new Map([[policy.applicationId, policy]])),
    /restore rejected/,
  );
  assert.equal(installed, previous);
  assert.deepEqual(calls, ["ip", "ip", "iptables", "iptables-restore"]);
});

function recordIptablesRestores(listing = "") {
  const batches: Array<{ rules: string[]; ignoreFailure: boolean }> = [];
  const runner: FirewallCommandRunner = {
    run(binary, args, options) {
      // No routed policies and nothing left over: routing and IPv6 are only read.
      if (binary === "ip" && args.includes("show")) {
        return { ok: true, output: "[]" };
      }
      if (binary === "iptables" || binary === "ip6tables") {
        assert.ok(args.includes("-S"));
        return { ok: true, output: binary === "iptables" ? listing : "" };
      }
      assert.equal(binary, "iptables-restore");
      assert.ok(args.includes("--noflush"));
      assert.ok(options?.input);
      batches.push({
        rules: options.input.trimEnd().split("\n"),
        ignoreFailure: options.ignoreFailure ?? false,
      });
      return { ok: true, output: "" };
    },
  };
  return { runner, batches };
}

const internetOnlyPolicy = () =>
  validatePolicy("app-1", {
    containerId: "container-1",
    containerIp: "172.18.0.2",
    allowCidrs: ["172.18.0.1/32", "192.168.1.20/32"],
    allowInternet: true,
    generation: 1,
  });

test("internet-only iptables rules reject local networks after the allowed destinations and DNS", () => {
  const { runner, batches } = recordIptablesRestores();
  const policy = internetOnlyPolicy();

  new IptablesAdapter("DOCKER-USER", runner).reconcile(
    new Map([[policy.applicationId, policy]]),
  );

  assert.deepEqual(batches[0]?.rules, [
    "*filter",
    ":REBROID_FW - [0:0]",
    ":RB_APP_APP1 - [0:0]",
    "-A RB_APP_APP1 -d 172.18.0.1/32 -j RETURN",
    "-A RB_APP_APP1 -d 192.168.1.20/32 -j RETURN",
    "-A RB_APP_APP1 -p udp --dport 53 -j RETURN",
    "-A RB_APP_APP1 -p tcp --dport 53 -j RETURN",
    "-A RB_APP_APP1 -d 0.0.0.0/8 -j REJECT",
    "-A RB_APP_APP1 -d 10.0.0.0/8 -j REJECT",
    "-A RB_APP_APP1 -d 100.64.0.0/10 -j REJECT",
    "-A RB_APP_APP1 -d 169.254.0.0/16 -j REJECT",
    "-A RB_APP_APP1 -d 172.16.0.0/12 -j REJECT",
    "-A RB_APP_APP1 -d 192.168.0.0/16 -j REJECT",
    "-A RB_APP_APP1 -d 224.0.0.0/4 -j REJECT",
    "-A RB_APP_APP1 -d 240.0.0.0/4 -j REJECT",
    "-A REBROID_FW -s 172.18.0.2 -j RB_APP_APP1",
    "-I DOCKER-USER 1 -j REBROID_FW",
    "COMMIT",
  ]);
});

test("internet-only nftables rules reject local networks without a catch-all reject", () => {
  const inputs: string[] = [];
  const runner: FirewallCommandRunner = {
    run(binary, args, options) {
      if (binary === "ip" && args.includes("show")) {
        return { ok: true, output: "[]" };
      }
      assert.equal(binary, "nft");
      if (args[0] === "list") return { ok: false, output: "" };
      inputs.push(options?.input ?? "");
      return { ok: true, output: "" };
    },
  };
  const policy = internetOnlyPolicy();

  detectAdapter("nftables", runner).reconcile(
    new Map([[policy.applicationId, policy]]),
  );

  assert.deepEqual(inputs[0]?.trimEnd().split("\n").slice(3, -2), [
    "  ip saddr 172.18.0.2 ip daddr { 172.18.0.1/32, 192.168.1.20/32 } accept",
    "  ip saddr 172.18.0.2 udp dport 53 accept",
    "  ip saddr 172.18.0.2 tcp dport 53 accept",
    "  ip saddr 172.18.0.2 ip daddr { 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16, 224.0.0.0/4, 240.0.0.0/4 } reject",
  ]);
});

test("forwarding jumps are replaced atomically before unused chains are removed", () => {
  const { runner, batches } = recordIptablesRestores(
    [
      "-N REBROID_FW",
      "-N RB_APP_RETIRED",
      "-N UNRELATED",
      "-A DOCKER-USER -j REBROID_FW",
      "-A DOCKER-USER -j REBROID_FW",
      "-A DOCKER-USER -j UNRELATED",
      "-A REBROID_FW -s 172.18.0.3/32 -j RB_APP_RETIRED",
    ].join("\n"),
  );
  const adapter = new IptablesAdapter("DOCKER-USER", runner);
  const policy = validatePolicy("app-1", {
    containerId: "container-1",
    containerIp: "172.18.0.2",
    allowCidrs: ["10.0.0.0/8"],
    generation: 1,
  });

  adapter.reconcile(new Map([[policy.applicationId, policy]]));

  assert.deepEqual(batches, [
    {
      rules: [
        "*filter",
        ":REBROID_FW - [0:0]",
        ":RB_APP_APP1 - [0:0]",
        "-A RB_APP_APP1 -d 10.0.0.0/8 -j RETURN",
        "-A RB_APP_APP1 -j REJECT",
        "-A REBROID_FW -s 172.18.0.2 -j RB_APP_APP1",
        "-D DOCKER-USER -j REBROID_FW",
        "-D DOCKER-USER -j REBROID_FW",
        "-I DOCKER-USER 1 -j REBROID_FW",
        "COMMIT",
      ],
      ignoreFailure: false,
    },
    {
      rules: ["*filter", "-F RB_APP_RETIRED", "-X RB_APP_RETIRED", "COMMIT"],
      ignoreFailure: true,
    },
  ]);
});

test("startup guards precede runtime allowlists when policies are committed", () => {
  const { runner, batches } = recordIptablesRestores();
  const adapter = new IptablesAdapter("FORWARD", runner);
  const runtime = validatePolicy("app-1", {
    containerId: "container-1",
    containerIp: "172.18.0.2",
    allowCidrs: ["10.0.0.0/8"],
    generation: 1,
  });
  const guard = validatePolicy("startup-app-1", {
    containerId: "guard-1",
    containerIp: "172.18.0.0/24",
    allowCidrs: [],
    generation: 2,
    startup: true,
  });
  const policies = new Map([
    [runtime.applicationId, runtime],
    [guard.applicationId, guard],
  ]);

  adapter.reconcile(policies);

  assert.equal(batches.length, 1);
  const { rules } = batches[0];
  assert.deepEqual(
    rules.filter((rule) => rule.startsWith("-A REBROID_FW ")),
    [
      "-A REBROID_FW -s 172.18.0.0/24 -j RB_APP_STARTUPAPP1",
      "-A REBROID_FW -s 172.18.0.2 -j RB_APP_APP1",
    ],
  );
  assert.deepEqual(
    rules.filter((rule) => rule.startsWith("-A RB_APP_STARTUPAPP1 ")),
    ["-A RB_APP_STARTUPAPP1 -j REJECT"],
  );
});

test("policy storage atomically replaces and reloads desired state", () => {
  const directory = mkdtempSync(join(tmpdir(), "rebroid-firewall-"));
  try {
    const statePath = join(directory, "policies.json");
    const store = new FirewallPolicyStore(statePath);
    const policy = validatePolicy("app-1", {
      containerId: "container-1",
      containerIp: "172.18.0.2",
      allowCidrs: ["10.0.0.0/8"],
      generation: 3,
    });
    const state = store.load();
    state.policies.set("app-1", policy);
    store.save(state);
    state.removals.set("app-2", 4);
    assert.equal(store.snapshot().removals.has("app-2"), false);
    store.save(state);
    const observed = store.snapshot();
    observed.policies.get("app-1")!.allowCidrs.push("192.0.2.0/24");
    assert.deepEqual(store.snapshot().policies.get("app-1")!.allowCidrs, [
      "10.0.0.0/8",
    ]);
    assert.equal(
      JSON.parse(readFileSync(statePath, "utf8")).policies[0].generation,
      3,
    );
    assert.deepEqual(new FirewallPolicyStore(statePath).load(), state);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a rejected policy commit keeps durable state and other staging files intact", () => {
  const directory = mkdtempSync(join(tmpdir(), "rebroid-firewall-"));
  try {
    const path = join(directory, "policies.json");
    const store = new FirewallPolicyStore(path);
    const original = store.load();
    store.save(original);
    const foreignStage = `${path}.${process.pid}.tmp`;
    writeFileSync(foreignStage, "left by a previous writer");
    const next = { ...original, lastReconciledAt: 42 };
    assert.throws(
      () =>
        store.save(next, () => {
          throw new Error("cancelled");
        }),
      /cancelled/,
    );
    assert.deepEqual(store.snapshot(), original);
    assert.deepEqual(new FirewallPolicyStore(path).load(), original);
    assert.equal(
      readFileSync(foreignStage, "utf8"),
      "left by a previous writer",
    );
    assert.equal(readdirSync(directory).length, 2);
    store.save(next);
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.deepEqual(new FirewallPolicyStore(path).load(), next);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("retrying a bulk operation preserves the caller's original policy inventory", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "rebroid-firewall-retry-"));
  context.onTestFinished(() =>
    rmSync(directory, { recursive: true, force: true }),
  );
  const store = new FirewallPolicyStore(join(directory, "state.json"));
  let reject = false;
  const { commands } = FirewallPolicyCommands.restore(store, () => ({
    name: "fake",
    reconcile() {
      if (reject) throw new Error("adapter unavailable");
    },
    egressRoutingSupport: () => ({ supported: true, reason: null }),
    routingInPlace: () => true,
  }));
  assert.ok(commands);
  const policy: FirewallPolicy = {
    applicationId: "app-1",
    containerId: "container-1",
    containerIp: "10.0.0.2",
    generation: 1,
    enabled: true,
    allowCidrs: [],
  };
  const desired = new Map([[policy.applicationId, policy]]);
  reject = true;
  assert.throws(() => commands.reconcile(desired, 10), /adapter unavailable/);
  assert.strictEqual(desired.get(policy.applicationId), policy);
  assert.equal(store.snapshot().policies.size, 0);
  reject = false;
  assert.equal(commands.reconcile(desired, 20), "applied");
  assert.strictEqual(desired.get(policy.applicationId), policy);
  assert.equal(
    store.snapshot().policies.get(policy.applicationId)?.generation,
    20,
  );
});
