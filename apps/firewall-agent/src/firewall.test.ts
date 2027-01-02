import { test } from "vitest";
import assert from "node:assert/strict";
import { validatePolicy } from "@rebroid/core/firewall/policy";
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
import { FirewallPolicyStore } from "./policy-store";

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

const namespace = "0a1b2c3d";

test("the service beside a host agent leaves the rules of another service alone", () => {
  const { runner, batches } = recordIptablesRestores(
    [
      "-N DOCKER-USER",
      "-N REBROID_FW",
      "-N RB_APP_OTHER",
      "-N REBROID_FW_0A1B2C3D",
      "-N RB_0A1B2C3D_GONE",
      "-A DOCKER-USER -j REBROID_FW",
      "-A DOCKER-USER -j REBROID_FW_0A1B2C3D",
    ].join("\n"),
  );
  const policy = validatePolicy("018f2d3c-4b5a-7c6d-8e9f-0a1b2c3d4e5f", {
    containerId: "container-1",
    containerIp: "10.213.0.18",
    allowCidrs: [],
    blockHost: true,
    generation: 1,
  });

  detectAdapter("docker-iptables", runner, namespace).reconcile(
    new Map([[policy.applicationId, policy]]),
  );

  const chain = "RB_0A1B2C3D_018F2D3C4B5A7C6D";
  assert.ok(chain.length <= 28);
  assert.deepEqual(batches, [
    {
      ignoreFailure: false,
      rules: [
        "*filter",
        ":REBROID_FW_0A1B2C3D - [0:0]",
        `:${chain} - [0:0]`,
        ":REBROID_FW_IN_0A1B2C3D - [0:0]",
        `-A ${chain} -j REJECT`,
        `-A REBROID_FW_0A1B2C3D -s 10.213.0.18 -j ${chain}`,
        "-D DOCKER-USER -j REBROID_FW_0A1B2C3D",
        "-I DOCKER-USER 1 -j REBROID_FW_0A1B2C3D",
        "-A REBROID_FW_IN_0A1B2C3D -s 10.213.0.18 -m conntrack --ctstate RELATED,ESTABLISHED --ctdir REPLY -j RETURN",
        "-A REBROID_FW_IN_0A1B2C3D -s 10.213.0.18 -j DROP",
        "-I INPUT 1 -j REBROID_FW_IN_0A1B2C3D",
        "COMMIT",
      ],
    },
    {
      ignoreFailure: true,
      rules: [
        "*filter",
        "-F RB_0A1B2C3D_GONE",
        "-X RB_0A1B2C3D_GONE",
        "COMMIT",
      ],
    },
  ]);
});

test("the service beside a host agent never reads or changes policy routing", () => {
  const runner: FirewallCommandRunner = {
    run(binary) {
      assert.notEqual(binary, "ip");
      assert.notEqual(binary, "ip6tables");
      return { ok: true, output: "" };
    },
  };
  const adapter = detectAdapter("docker-iptables", runner, namespace);
  adapter.reconcile(new Map());
  assert.equal(adapter.egressRoutingSupport().supported, false);
  assert.equal(adapter.routingInPlace(new Map()), true);
});
