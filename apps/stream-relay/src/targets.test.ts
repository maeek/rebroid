import assert from "node:assert/strict";
import test from "node:test";
import { RelayTargets } from "./targets";

const hostAddresses = ["192.168.122.1", "10.213.7.5", "2001:db8::1"];
const targets = new RelayTargets(
  [{ network: "10.213.0.0", prefix: 16 }],
  () => hostAddresses,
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
  test(`refuses ${kind} as a guest`, () => {
    assert.throws(() => targets.guest(address), refused);
  });
}

for (const address of ["192.168.122.50", "203.0.113.9", "fd00::5"]) {
  test(`allows the guest ${address}`, () => {
    assert.equal(targets.guest(address), address);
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

test("reads the host's addresses for every request", () => {
  const own: string[] = [];
  const changing = new RelayTargets([], () => own);
  assert.equal(changing.guest("192.168.50.2"), "192.168.50.2");
  own.push("192.168.50.2");
  assert.throws(() => changing.guest("192.168.50.2"), refused);
});
