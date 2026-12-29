import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fixedAddressProblem,
  type FixedAddressProblem,
  hostPortsClash,
  type IpVersion,
} from "./docker-values";

const network = {
  subnets: ["172.20.0.0/16", "10.9.8.64/29", "fd00:20::/64"],
  gateways: ["172.20.0.1", "fd00:20::1"],
};

const answers = (
  version: IpVersion,
  expected: Record<string, FixedAddressProblem | null>,
  on: Parameters<typeof fixedAddressProblem>[2] = network,
) => {
  for (const [address, problem] of Object.entries(expected))
    assert.equal(fixedAddressProblem(address, version, on), problem, address);
};

test("an IPv4 address has to be a free place of a subnet", () => {
  answers(4, {
    "172.20.0.2": null,
    "172.20.255.254": null,
    "10.9.8.65": null,
    "172.20.0.0": "reserved",
    "172.20.255.255": "reserved",
    "10.9.8.71": "reserved",
    "172.20.0.1": "gateway",
    "172.21.0.2": "outside-subnets",
    "10.9.8.72": "outside-subnets",
  });
});

test("an IPv6 address may be the last one of its subnet", () => {
  answers(6, {
    "fd00:20::9": null,
    "FD00:0020:0:0::9": null,
    "fd00:20::10.0.0.9": null,
    "fd00:20::ffff:ffff:ffff:ffff": null,
    "fd00:20::": "reserved",
    "fd00:20:0:0:0:0:0:1": "gateway",
    "fd00:20:0:1::9": "outside-subnets",
  });
});

test("only a whole address of the asked version is one", () => {
  for (const address of [
    "",
    "172.20.0",
    "172.20.0.256",
    "172.20.0.09",
    "172.20.0.9/16",
    " 172.20.0.9",
    "0x7f.0.0.1",
    "fd00:20::9",
  ])
    answers(4, { [address]: "not-an-address" });
  for (const address of [
    "",
    ":",
    "fd00:20:::9",
    "fd00::20::9",
    "fd00:20:0:0:0:0:9",
    "1:2:3:4:5:6:7:8:9",
    "1:2:3:4:5:6:7:8::",
    "fd00:20::12345",
    "fd00:20::g",
    "fd00:20::9%eth0",
    "fd00:20::1.2.3",
    "172.20.0.9",
  ])
    answers(6, { [address]: "not-an-address" });
});

test("a network without a subnet of that version gives no address", () => {
  const ipv4Only = { subnets: ["172.20.0.0/16"], gateways: [] };
  answers(6, { "fd00:20::9": "no-subnet" }, ipv4Only);
  answers(4, { "172.20.0.1": null }, ipv4Only);
  const unusable = { subnets: ["", "172.20.0.0", "1.2.3.4/33"], gateways: [] };
  answers(4, { "172.20.0.9": "no-subnet" }, unusable);
});

test("a subnet of one or two IPv4 addresses reserves none", () => {
  const small = { subnets: ["10.0.0.4/31", "10.0.1.1/32"], gateways: [] };
  answers(4, { "10.0.0.4": null, "10.0.0.5": null, "10.0.1.1": null }, small);
});

test("a prefix of zero and a gateway with a prefix are understood", () => {
  const everything = { subnets: ["0.0.0.0/0"], gateways: ["1.1.1.1/24"] };
  answers(4, { "8.8.8.8": null, "1.1.1.1": "gateway" }, everything);
});

test("two ports clash when only one of them could listen", () => {
  const at = (
    hostIp: string | null,
    hostPort: number | null = 80,
    protocol = "tcp",
  ) => ({ hostIp, hostPort, protocol });
  for (const [one, other, clash] of [
    [at(null), at(null), true],
    [at(null), at("127.0.0.1"), true],
    [at("0.0.0.0"), at("127.0.0.1"), true],
    [at("::"), at("::1"), true],
    [at("0.0.0.0"), at("::"), false],
    [at("0.0.0.0"), at("::1"), false],
    [at("127.0.0.1"), at("192.168.1.2"), false],
    [at(null), at(null, 81), false],
    [at(null), at(null, 80, "udp"), false],
    [at(null, null), at(null, null), false],
  ] as const) {
    assert.equal(hostPortsClash(one, other), clash);
    assert.equal(hostPortsClash(other, one), clash);
  }
});
