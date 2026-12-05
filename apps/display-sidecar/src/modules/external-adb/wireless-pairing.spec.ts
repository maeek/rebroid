import assert from "node:assert/strict";
import { test } from "node:test";
import type { NetworkInterfaceInfoIPv4 } from "node:os";
import { isProtectedBrokerAddress } from "./broker-network";
import { pairWirelessDevice } from "./wireless-pairing";

test("only the configured device interface admits LAN peers", () => {
  const iface = (address: string): NetworkInterfaceInfoIPv4 => ({
    address,
    family: "IPv4",
    cidr: address + "/24",
    netmask: "255.255.255.0",
    internal: false,
    mac: "",
  });
  const interfaces = {
    wifi: [iface("192.168.1.1")],
    services: [iface("172.20.0.2")],
  };
  assert.ok(isProtectedBrokerAddress("192.168.1.18", interfaces));
  assert.equal(
    isProtectedBrokerAddress("192.168.1.18", interfaces, "wifi"),
    false,
  );
  for (const host of [
    "192.168.1.1",
    "192.168.1.0",
    "192.168.1.255",
    "172.20.0.3",
  ])
    assert.ok(isProtectedBrokerAddress(host, interfaces, "wifi"));
});

test("QR discovery binds the scan and TLS connection to their own service, host and port", async () => {
  const qr = {
    method: "qr",
    service: "studio-" + "a".repeat(24),
    password: "b".repeat(32),
  } as const;
  const endpoint = "192.168.1.18:40123";
  const list = [
    "studio-other _adb-tls-pairing._tcp 192.168.1.19:8888",
    `${qr.service} _adb-tls-pairing._tcp. ${endpoint}`,
    "adb-phone _adb-tls-connect._tcp 192.168.1.19:49999",
    "adb-phone _adb-tls-connect._tcp 192.168.1.18:38115",
  ].join("\n");
  const calls: string[] = [];
  const services = async () => {
    calls.push("mdns");
    return list;
  };
  const pair = async (target: string, password: string) => {
    calls.push(target);
    assert.equal(password, qr.password);
    return `Successfully paired to ${target} [guid=adb-phone]`;
  };
  assert.deepEqual(
    await pairWirelessDevice(qr, () => "not_allowed", services, pair),
    { status: "not_allowed", pairingEndpoint: endpoint },
  );
  assert.deepEqual(calls, ["mdns"]);
  assert.deepEqual(
    await pairWirelessDevice(qr, () => undefined, services, pair),
    {
      status: "paired",
      pairingEndpoint: endpoint,
      connectionEndpoint: "192.168.1.18:38115",
    },
  );
  assert.deepEqual(calls.slice(1), ["mdns", endpoint, "mdns"]);
  assert.deepEqual(
    await pairWirelessDevice(
      qr,
      () => undefined,
      async () =>
        list + "\n" + qr.service + " _adb-tls-pairing._tcp 192.168.1.19:8888",
      pair,
    ),
    { status: "waiting" },
  );
});

test("code pairing accepts success without multicast and treats an ADB failure message as failure", async () => {
  const input = {
    method: "code",
    endpoint: "192.168.1.18:40123",
    password: "001234",
  } as const;
  const blocked = await pairWirelessDevice(
    input,
    () => "network_blocked",
    async () => "",
    () => assert.fail("blocked connection"),
  );
  assert.equal(blocked.status, "network_blocked");
  const result = await pairWirelessDevice(
    input,
    () => undefined,
    async () => {
      throw new Error();
    },
    async (target, pin) => {
      assert.equal(target, input.endpoint);
      assert.equal(pin, "001234");
      return "Successfully paired to 192.168.1.18:40123 [guid=adb-phone]";
    },
  );
  assert.equal(result.status, "paired");
  assert.equal(result.connectionEndpoint, undefined);
  assert.deepEqual(
    await pairWirelessDevice(
      input,
      () => undefined,
      async () => "",
      async () => "Failed: wrong password",
    ),
    { status: "failed" },
  );
});
