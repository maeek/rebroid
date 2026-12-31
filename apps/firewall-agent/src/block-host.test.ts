import { test, vi, type TestContext } from "vitest";
import assert from "node:assert/strict";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { FakeHost, startAgent } from "./testing/fake-host";

const ADAPTERS = ["docker-iptables", "podman-iptables", "nftables"] as const;
type AdapterName = (typeof ADAPTERS)[number];

/** The rules for traffic to the host itself; undefined without a chain for them. */
const inputRules = (host: FakeHost, adapter: AdapterName) => {
  if (adapter !== "nftables") return host.ipv4.chains.get("REBROID_FW_IN");
  const [, rules] =
    / chain input \{\n {2}type filter hook input priority -1; policy accept;\n([^}]*) \}/.exec(
      host.nftRuleset ?? "",
    ) ?? [];
  return rules
    ?.trimEnd()
    .split("\n")
    .map((rule) => rule.trim());
};

const REPLIES = {
  iptables:
    "-m conntrack --ctstate RELATED,ESTABLISHED --ctdir REPLY -j RETURN",
  nftables: "ct state established,related ct direction reply accept",
};

/** The rules that keep a source from the host, with or without DNS. */
const blockedSource = (adapter: AdapterName, source: string, dns = false) =>
  adapter === "nftables"
    ? [
        `ip saddr ${source} ${REPLIES.nftables}`,
        ...(dns
          ? [
              `ip saddr ${source} udp dport 53 accept`,
              `ip saddr ${source} tcp dport 53 accept`,
            ]
          : []),
        `ip saddr ${source} drop`,
      ]
    : [
        `-s ${source} ${REPLIES.iptables}`,
        ...(dns
          ? [
              `-s ${source} -p udp --dport 53 -j RETURN`,
              `-s ${source} -p tcp --dport 53 -j RETURN`,
            ]
          : []),
        `-s ${source} -j DROP`,
      ];

const routedDnsDrops = (adapter: AdapterName, source: string, bridge: string) =>
  ["udp", "tcp"].map((protocol) =>
    adapter === "nftables"
      ? `ip saddr ${source} iifname "${bridge}" ${protocol} dport 53 drop`
      : `-s ${source} -i ${bridge} -p ${protocol} --dport 53 -j DROP`,
  );

const workspace = (fields: Record<string, unknown> = {}) => ({
  containerId: "workspace-1",
  containerIp: "172.20.0.2",
  allowCidrs: [],
  allowInternet: true,
  blockHost: true,
  generation: 1,
  ...fields,
});

const guard = (fields: Record<string, unknown> = {}) => ({
  containerId: "guard-1",
  containerIp: "172.20.0.0/24",
  allowCidrs: [],
  blockHost: true,
  generation: 1,
  startup: true,
  ...fields,
});

const routedDevice = (fields: Record<string, unknown> = {}) => ({
  containerId: "device-1",
  containerIp: "172.18.0.2",
  allowCidrs: [],
  allowInternet: true,
  generation: 1,
  egress: {
    gatewayIp: "172.30.0.2",
    egressBridge: "rbeg0",
    sourceBridge: "br-device1",
    table: 52000,
  },
  ...fields,
});

type Send = ReturnType<typeof startAgent>["send"];

const put = async (send: Send, id: string, policy: unknown) =>
  (await send("PUT", `/v1/policies/${id}`, policy)).status;

/** Runs a test on every adapter, each on a host of its own. */
const onEveryAdapter = (
  name: string,
  run: (context: TestContext, adapter: AdapterName) => Promise<void> | void,
) => {
  for (const adapter of ADAPTERS) {
    test(`${name} (${adapter})`, (context) => run(context, adapter));
  }
};

onEveryAdapter(
  "a container with internet access reaches the host only for replies and DNS",
  async (context, adapter) => {
    const host = new FakeHost();
    const { send } = startAgent(context, host, adapter);

    assert.equal(await put(send, "workspace-1", workspace()), 200);

    assert.deepEqual(
      inputRules(host, adapter),
      blockedSource(adapter, "172.20.0.2", true),
    );
    if (adapter !== "nftables") {
      assert.deepEqual(host.ipv4.chains.get("INPUT"), ["-j REBROID_FW_IN"]);
    }
  },
);

onEveryAdapter(
  "a container without internet access reaches the host only for replies",
  async (context, adapter) => {
    const host = new FakeHost();
    const { send } = startAgent(context, host, adapter);

    await put(send, "workspace-1", workspace({ allowInternet: false }));

    assert.deepEqual(
      inputRules(host, adapter),
      blockedSource(adapter, "172.20.0.2"),
    );
  },
);

onEveryAdapter(
  "the host stays blocked without destination filtering",
  async (context, adapter) => {
    const host = new FakeHost();
    const { send } = startAgent(context, host, adapter);

    await put(
      send,
      "workspace-1",
      workspace({ enabled: false, allowInternet: false }),
    );

    assert.deepEqual(
      inputRules(host, adapter),
      blockedSource(adapter, "172.20.0.2"),
    );
  },
);

onEveryAdapter(
  "a routed container's DNS is dropped before its replies pass",
  async (context, adapter) => {
    const host = new FakeHost();
    const { send } = startAgent(context, host, adapter);

    await put(send, "workspace-1", routedDevice({ blockHost: true }));

    assert.deepEqual(inputRules(host, adapter), [
      ...routedDnsDrops(adapter, "172.18.0.2", "br-device1"),
      ...blockedSource(adapter, "172.18.0.2"),
    ]);
  },
);

onEveryAdapter(
  "a startup guard blocks its whole subnet ahead of the container's own rules",
  async (context, adapter) => {
    const host = new FakeHost();
    const { send } = startAgent(context, host, adapter);

    await put(send, "workspace-1", workspace());
    assert.equal(await put(send, "startup-workspace-1", guard()), 200);

    const expected = [
      ...blockedSource(adapter, "172.20.0.0/24"),
      ...blockedSource(adapter, "172.20.0.2", true),
    ];
    assert.deepEqual(inputRules(host, adapter), expected);

    // A complete snapshot does not know the guard and leaves it alone.
    assert.equal(
      (
        await send("PUT", "/v1/reconcile", {
          startedAt: 5,
          policies: [{ applicationId: "workspace-1", ...workspace() }],
        })
      ).status,
      200,
    );
    assert.deepEqual(inputRules(host, adapter), expected);
  },
);

onEveryAdapter(
  "devices keep their access to the host beside a blocked container",
  async (context, adapter) => {
    const host = new FakeHost();
    const { send } = startAgent(context, host, adapter);
    const device = routedDevice({
      containerId: "device-2",
      containerIp: "172.19.0.2",
      egress: undefined,
    });

    await put(send, "device-2", device);
    assert.equal(inputRules(host, adapter), undefined);
    assert.deepEqual(host.ipv4.chains.get("INPUT"), []);

    await put(send, "device-1", routedDevice());
    const deviceRules = routedDnsDrops(adapter, "172.18.0.2", "br-device1");
    assert.deepEqual(inputRules(host, adapter), deviceRules);

    await put(send, "workspace-1", workspace());
    assert.deepEqual(inputRules(host, adapter), [
      ...deviceRules,
      ...blockedSource(adapter, "172.20.0.2", true),
    ]);
  },
);

onEveryAdapter(
  "blocking the host changes no rule for forwarded traffic",
  async (context, adapter) => {
    const forwarding = async (blockHost: boolean) => {
      const host = new FakeHost();
      const { send } = startAgent(context, host, adapter);
      await put(send, "workspace-1", workspace({ blockHost }));
      return adapter === "nftables"
        ? host.nftRuleset?.split(" chain input {")[0].replace(/\n\}\n$/, "\n")
        : ["DOCKER-USER", "FORWARD", "REBROID_FW", "RB_APP_WORKSPACE1"].map(
            (chain) => host.ipv4.chains.get(chain),
          );
    };

    assert.deepEqual(await forwarding(true), await forwarding(false));
  },
);

onEveryAdapter(
  "the rules for the host are retired with the last policy that needs them",
  async (context, adapter) => {
    const host = new FakeHost();
    const { send } = startAgent(context, host, adapter);
    await put(send, "device-1", routedDevice());
    await put(send, "workspace-1", workspace());

    await send(
      "DELETE",
      "/v1/policies/device-1?containerId=device-1&generation=2",
    );
    assert.deepEqual(
      inputRules(host, adapter),
      blockedSource(adapter, "172.20.0.2", true),
    );

    await send(
      "DELETE",
      "/v1/policies/workspace-1?containerId=workspace-1&generation=2",
    );
    assert.equal(inputRules(host, adapter), undefined);
    assert.deepEqual(host.ipv4.chains.get("INPUT"), []);
  },
);

onEveryAdapter(
  "a refreshed or replaced policy sets again whether the host is blocked",
  async (context, adapter) => {
    const host = new FakeHost();
    const { send } = startAgent(context, host, adapter);
    await put(send, "workspace-1", workspace({ revision: 1 }));

    assert.equal(
      await put(
        send,
        "workspace-1/refresh",
        workspace({ revision: 1, generation: 2, allowInternet: false }),
      ),
      200,
    );
    assert.deepEqual(
      inputRules(host, adapter),
      blockedSource(adapter, "172.20.0.2"),
    );

    await put(
      send,
      "workspace-1",
      workspace({ revision: 2, generation: 3, blockHost: false }),
    );
    assert.equal(inputRules(host, adapter), undefined);
  },
);

onEveryAdapter(
  "a restarted agent blocks the host again from its saved policies",
  async (context, adapter) => {
    let savedPath = "";
    const { send } = startAgent(context, new FakeHost(), adapter, (path) => {
      savedPath = path;
    });
    await put(send, "workspace-1", workspace());
    await put(send, "startup-workspace-1", guard());

    // The host lost its rules in a reboot.
    const host = new FakeHost();
    const { recovery } = startAgent(context, host, adapter, (path) =>
      copyFileSync(savedPath, path),
    );

    assert.ok(recovery.commands);
    assert.deepEqual(inputRules(host, adapter), [
      ...blockedSource(adapter, "172.20.0.0/24"),
      ...blockedSource(adapter, "172.20.0.2", true),
    ]);
  },
);

onEveryAdapter(
  "saved policies from before the host could be blocked leave it open",
  async (context, adapter) => {
    const host = new FakeHost();
    let statePath = "";
    const { blockHost: _blockHost, ...older } = workspace();
    const { send } = startAgent(context, host, adapter, (path) => {
      statePath = path;
      writeFileSync(
        path,
        JSON.stringify({
          policies: [{ applicationId: "app-1", enabled: true, ...older }],
          removals: [],
          revisions: [],
          lastReconciledAt: null,
        }),
      );
    });
    assert.equal(inputRules(host, adapter), undefined);

    await put(send, "workspace-1", workspace());
    const saved = JSON.parse(readFileSync(statePath, "utf8")) as {
      policies: { applicationId: string; blockHost?: boolean }[];
    };
    assert.deepEqual(
      saved.policies.map(({ applicationId, blockHost }) => [
        applicationId,
        blockHost,
      ]),
      [
        ["app-1", undefined],
        ["workspace-1", true],
      ],
    );
  },
);

onEveryAdapter(
  "a failed commit blocks the host again as the committed policies do",
  async (context, adapter) => {
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const host = new FakeHost();
    const { send } = startAgent(context, host, adapter);
    await put(send, "workspace-1", workspace());
    const committedChains = structuredClone(host.ipv4.chains);
    const committedRuleset = host.nftRuleset;

    // The forwarding and input rules are already replaced when the new route fails.
    let replaced: string[] | undefined;
    host.failWhen = (binary, args) => {
      if (binary !== "ip" || args[0] !== "-batch") return false;
      replaced ??= inputRules(host, adapter);
      return true;
    };
    assert.equal(
      await put(
        send,
        "workspace-1",
        routedDevice({ containerId: "workspace-1", generation: 2 }),
      ),
      500,
    );

    assert.deepEqual(
      replaced,
      routedDnsDrops(adapter, "172.18.0.2", "br-device1"),
    );
    assert.deepEqual(host.ipv4.chains, committedChains);
    assert.equal(host.nftRuleset, committedRuleset);
  },
);
