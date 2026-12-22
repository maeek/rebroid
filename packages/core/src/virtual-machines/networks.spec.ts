import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createNetworkSchema,
  networkConfigSchema,
  networkListSchema,
  setNetworkAutostartSchema,
  updateNetworkConfigSchema,
} from "./networks";

type Json = Record<string, unknown>;
type Change = [path: string, value: unknown];

/** The body with one value replaced, or taken out when it is undefined. */
const changed = (body: Json, [path, value]: Change): Json => {
  const copy = structuredClone(body);
  const keys = path.split(".");
  const last = keys.pop() as string;
  const holder = keys.reduce((part, key) => part[key] as Json, copy);
  if (value === undefined) delete holder[last];
  else holder[last] = value;
  return copy;
};

const accepted = (
  schema: { safeParse(value: unknown): { success: boolean } },
  body: Json,
  changes: Change[],
) =>
  changes
    .filter((change) => schema.safeParse(changed(body, change)).success)
    .map(([path]) => path);
const pathsOf = (changes: Change[]) => changes.map(([path]) => path);

const network = {
  name: "lab",
  forward: "nat",
  bridge: "virbr-lab",
  ipv4: {
    address: "192.168.50.1",
    prefix: 24,
    dhcp: { start: "192.168.50.100", end: "192.168.50.200" },
  },
  autostart: true,
  start: true,
};

const rate = { average: 1, peak: 2, burst: null };
const settings = {
  forward: {
    mode: "nat",
    device: "eth0",
    interfaces: ["eth0"],
    natPorts: { start: 1024, end: 65535 },
  },
  bridge: { name: "virbr0", stp: true, delay: 0 },
  mtu: 1500,
  domain: { name: "lab", localOnly: false },
  ips: [
    {
      family: "ipv4",
      address: "10.0.0.1",
      prefix: 24,
      dhcp: {
        ranges: [{ start: "10.0.0.2", end: "10.0.0.9" }],
        hosts: [{ mac: "52:54:00:00:00:01", name: null, ip: "10.0.0.3" }],
      },
    },
  ],
  dns: {
    enabled: true,
    forwarders: ["1.1.1.1"],
    hosts: [{ ip: "10.0.0.1", hostnames: ["gateway"] }],
  },
  portGroups: [
    {
      name: "web",
      isDefault: true,
      vlanTag: 5,
      bandwidth: { inbound: rate, outbound: null },
    },
  ],
  bandwidth: { inbound: null, outbound: rate },
};
const update = { expectedRevision: "r", settings };

test("an autostart request is one flag", () => {
  assert.deepEqual(
    accepted(setNetworkAutostartSchema, { enabled: true }, [
      ["enabled", false],
      ["enabled", null],
      ["enabled", "yes"],
      ["more", 1],
    ]),
    ["enabled"],
  );
});

test("a new network may leave out its bridge and DHCP range", () => {
  const changes: Change[] = [
    ["bridge", undefined],
    ["bridge", null],
    ["ipv4.dhcp", undefined],
    ["ipv4.dhcp", null],
    ["name", "x".repeat(63)],
    ["bridge", "x".repeat(15)],
  ];
  assert.deepEqual(
    accepted(createNetworkSchema, network, changes),
    pathsOf(changes),
  );
});

test("a new network is trimmed before its lengths are checked", () => {
  const padded = changed(changed(network, ["name", ` ${"x".repeat(63)} `]), [
    "ipv4.dhcp.start",
    "  255.255.255.255  ",
  ]);
  const parsed = createNetworkSchema.parse(padded);
  assert.equal(parsed.name, "x".repeat(63));
  assert.equal(parsed.ipv4.dhcp?.start, "255.255.255.255");
});

test("a new network refuses empty text, values over a limit and unknown fields", () => {
  assert.deepEqual(
    accepted(createNetworkSchema, network, [
      ["name", " "],
      ["name", "x".repeat(64)],
      ["forward", "route"],
      ["bridge", ""],
      ["bridge", "x".repeat(16)],
      ["ipv4", undefined],
      ["ipv4", []],
      ["ipv4.address", ""],
      ["ipv4.address", "x".repeat(16)],
      ["ipv4.prefix", 7],
      ["ipv4.prefix", 31],
      ["ipv4.prefix", 24.5],
      ["ipv4.dhcp.end", undefined],
      ["ipv4.dhcp.end", "x".repeat(16)],
      ["start", undefined],
      ["more", 1],
      ["ipv4.more", 1],
      ["ipv4.dhcp.more", 1],
    ]),
    [],
  );
});

test("a settings change takes empty values where a network may have none", () => {
  const changes: Change[] = [
    ["settings.forward.device", null],
    ["settings.forward.device", ""],
    ["settings.forward.natPorts", null],
    ["settings.bridge.name", null],
    ["settings.bridge.delay", null],
    ["settings.mtu", null],
    ["settings.domain.name", null],
    ["settings.ips", []],
    ["settings.ips.0.dhcp", null],
    ["settings.ips.0.dhcp.hosts.0.mac", ` ${"x".repeat(17)} `],
    ["settings.portGroups.0.vlanTag", null],
    ["settings.portGroups.0.bandwidth", null],
    ["settings", undefined],
    ["xml", "<network/>"],
  ];
  assert.deepEqual(
    accepted(updateNetworkConfigSchema, update, changes),
    pathsOf(changes),
  );
});

test("a settings change refuses values over a limit", () => {
  const text = (length: number) => "x".repeat(length);
  const items = (count: number, item: unknown) =>
    Array.from({ length: count }, () => item);
  const { ips, dns, portGroups } = settings;
  assert.deepEqual(
    accepted(updateNetworkConfigSchema, update, [
      ["expectedRevision", ""],
      ["expectedRevision", text(65)],
      ["xml", ""],
      ["xml", text(1_048_577)],
      ["settings.forward.mode", "hostdev"],
      ["settings.forward.device", text(16)],
      ["settings.forward.interfaces", [" "]],
      ["settings.forward.interfaces", items(65, "eth0")],
      ["settings.forward.natPorts.start", -1],
      ["settings.bridge.name", text(16)],
      ["settings.bridge.delay", 1.5],
      ["settings.mtu", 4_294_967_296],
      ["settings.domain.name", text(254)],
      ["settings.ips", items(17, ips[0])],
      ["settings.ips.0.address", ""],
      ["settings.ips.0.address", text(46)],
      ["settings.ips.0.prefix", 129],
      ["settings.ips.0.dhcp.ranges", items(1025, ips[0].dhcp.ranges[0])],
      ["settings.ips.0.dhcp.hosts", items(1025, ips[0].dhcp.hosts[0])],
      ["settings.ips.0.dhcp.hosts.0.mac", text(18)],
      ["settings.ips.0.dhcp.hosts.0.name", text(254)],
      ["settings.dns.forwarders", items(17, "1.1.1.1")],
      ["settings.dns.hosts", items(1025, dns.hosts[0])],
      ["settings.dns.hosts.0.hostnames", items(33, "a")],
      ["settings.dns.hosts.0.hostnames.0", text(254)],
      ["settings.portGroups", items(257, portGroups[0])],
      ["settings.portGroups.0.name", text(64)],
      ["settings.bandwidth.outbound.average", 4_294_967_296],
    ]),
    [],
  );
});

test("a settings change refuses missing parts and unknown fields at every depth", () => {
  const objects = (value: unknown, path: string): string[] =>
    typeof value === "object" && value !== null
      ? [
          ...(Array.isArray(value) ? [] : [path]),
          ...Object.entries(value).flatMap(([key, part]) =>
            objects(part, `${path}.${key}`),
          ),
        ]
      : [];
  const paths = objects(settings, "settings");
  assert.equal(paths.length, 16);
  assert.deepEqual(
    accepted(updateNetworkConfigSchema, update, [
      ["more", 1],
      ...paths.map((path): Change => [`${path}.more`, 1]),
      ...Object.keys(settings).map((key): Change => [
        `settings.${key}`,
        undefined,
      ]),
      ["settings.bridge.name", undefined],
      ["settings.forward", []],
    ]),
    [],
  );
});

test("an answer has no limits and drops what it does not know", () => {
  const config = {
    revision: "r",
    name: "x".repeat(300),
    active: true,
    xml: "<network/>",
    settings: {
      ...settings,
      domain: { name: "x".repeat(300), localOnly: false },
      mtu: -1,
    },
    restartPending: false,
  };
  assert.deepEqual(
    networkConfigSchema.parse(
      changed({ ...config, more: 1 }, ["settings.bridge.more", 1]),
    ),
    config,
  );
  const list = {
    host: {
      hostId: "a",
      name: "A",
      kind: "local",
      state: "connected",
      available: true,
      stale: false,
      refreshedAt: null,
    },
    networks: [
      {
        hostId: "a",
        uuid: "u",
        name: "made elsewhere",
        state: "active",
        autostart: false,
        forward: "hostdev",
        bridge: null,
        ipRanges: [
          { family: "ipv6", address: "", prefix: null, dhcpRanges: [] },
        ],
        warning: { code: "xml-unreadable", message: "m" },
      },
    ],
  };
  assert.deepEqual(networkListSchema.parse(list), list);
});
