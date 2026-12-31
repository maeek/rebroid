import { test } from "vitest";
import assert from "node:assert/strict";
import { RelayTargets } from "./targets";
import { interfacesOf } from "./testing/relay";

const targets = new RelayTargets([{ network: "10.213.0.0", prefix: 16 }], () =>
  interfacesOf({
    eth0: ["2001:db8::1/64"],
    br0: ["192.168.1.2/24", "fd00:1::2/64"],
    virbr0: ["192.168.122.1/24"],
    "br-lan": ["192.168.2.1/24"],
    "br-0123456789ab": ["10.213.7.5/28", "172.20.0.1/16", "fd00:20::1/64"],
    docker0: ["172.17.0.1/16"],
    docker_gwbridge: ["172.18.0.1/16"],
    rbeg3: ["172.31.0.1/29"],
    podman1: ["10.89.0.1/24"],
    "cni-podman0": ["10.88.0.1/16"],
  }),
);
const refused = { code: "target_refused" };

for (const [kind, address] of [
  ["nothing", ""],
  ["a name", "guest.example.com"],
  ["localhost", "localhost"],
  ["a shortened address", "127.1"],
  ["a number", "2130706433"],
  ["a leading zero", "010.0.0.5"],
  ["a port", "192.168.122.50:22"],
  ["loopback", "127.0.0.53"],
  ["IPv6 loopback", "::1"],
  ["the unspecified address", "0.0.0.0"],
  ["the unspecified IPv6 address", "::"],
  ["link-local", "169.254.169.254"],
  ["IPv6 link-local", "fe80::1"],
  ["an address with a zone", "fd00::5%eth0"],
  ["multicast", "224.0.0.251"],
  ["IPv6 multicast", "ff02::1"],
  ["broadcast", "255.255.255.255"],
  ["IPv4-mapped", "::ffff:192.168.122.50"],
  ["IPv4-mapped in hexadecimal", "::ffff:c0a8:7a32"],
  ["an address of the host", "192.168.122.1"],
  ["an IPv6 address of the host, spelled out", "2001:0db8:0:0:0:0:0:0001"],
  ["a workspace", "10.213.4.18"],
]) {
  test(`refuses ${kind} as a guest and as a remote host`, () => {
    assert.throws(() => targets.guest(address), refused);
    assert.equal(targets.allowsRemote(address), false);
  });
}

for (const address of ["192.168.122.50", "203.0.113.9", "fd00::5"]) {
  test(`allows the guest ${address}`, () => {
    assert.equal(targets.guest(address), address);
    assert.equal(targets.allowsRemote(address), true);
  });
}

for (const [kind, address] of [
  ["Alibaba Cloud's metadata service", "100.100.100.200"],
  ["Azure's metadata service", "168.63.129.16"],
  ["the older metadata service of Oracle Cloud", "192.0.0.192"],
  ["the IPv6 metadata service of AWS", "fd00:ec2::254"],
  ["the pod identity service of AWS", "fd00:ec2::23"],
  ["the IPv6 metadata service of Google Cloud", "fd20:ce::254"],
  ["the IPv6 metadata service of Oracle Cloud", "fd00:c1::a9fe:a9fe"],
  ["the IPv6 metadata service of Scaleway", "fd00:42::42"],
  ["a translated address", "::ffff:0:7f00:1"],
  ["an address behind NAT64", "64:ff9b::7f00:1"],
  ["an address behind a local NAT64", "64:ff9b:1::7f00:1"],
  ["a 6to4 address", "2002:7f00:1::1"],
  ["a Teredo address", "2001:0:7f00:1::1"],
  ["a container on Docker's default network", "172.17.0.2"],
  ["a container of Swarm", "172.18.0.9"],
  ["a container on another network", "172.20.255.4"],
  ["a container's IPv6 address", "fd00:20::5"],
  ["an egress gateway", "172.31.0.2"],
  ["a container of podman", "10.89.0.7"],
  ["a container of podman's older networks", "10.88.3.7"],
]) {
  test(`refuses ${kind} as a remote host only`, () => {
    assert.equal(targets.guest(address), address);
    assert.equal(targets.allowsRemote(address), false);
  });
}

for (const [kind, address] of [
  ["behind a LAN bridge", "192.168.1.40"],
  ["behind a LAN bridge over IPv6", "fd00:1::40"],
  ["behind a bridge named like a container's", "192.168.2.40"],
  ["on a libvirt network", "192.168.122.50"],
  ["on the internet over IPv6", "2001:4860:4860::8888"],
]) {
  test(`allows a remote host ${kind}`, () => {
    assert.equal(targets.allowsRemote(address), true);
  });
}

for (const [kind, address] of [
  ["nothing", ""],
  ["a name", "workspace"],
  ["an address outside the ranges", "10.214.0.2"],
  ["the network's own address", "10.213.4.16"],
  ["the gateway of a block", "10.213.4.17"],
  ["the gateway of the first block", "10.213.0.1"],
  ["the broadcast address of a block", "10.213.4.31"],
  ["an address of the host", "10.213.7.5"],
  ["an IPv4-mapped address", "::ffff:10.213.4.18"],
  ["loopback", "127.0.0.2"],
]) {
  test(`refuses ${kind} as a workspace`, () => {
    assert.throws(() => targets.workspace(address), refused);
  });
}

test("allows an address of a workspace block", () => {
  assert.equal(targets.workspace("10.213.4.18"), "10.213.4.18");
  assert.equal(targets.workspace("10.213.255.242"), "10.213.255.242");
});

test("reads the host's interfaces for every request", () => {
  const named: Record<string, string[]> = {};
  const changing = new RelayTargets([], () => interfacesOf(named));
  assert.equal(changing.guest("192.168.50.2"), "192.168.50.2");
  assert.equal(changing.allowsRemote("172.17.0.2"), true);
  named.eth1 = ["192.168.50.2/24"];
  named.docker0 = ["172.17.0.1/16"];
  assert.throws(() => changing.guest("192.168.50.2"), refused);
  assert.equal(changing.allowsRemote("172.17.0.2"), false);
});
