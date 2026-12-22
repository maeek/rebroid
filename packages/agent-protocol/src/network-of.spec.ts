import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { networkOf, oldestOfLargestNetwork } from "./network-of";

describe("networks", () => {
  it("are an IPv4 address or the first half of an IPv6 address", () => {
    assert.equal(networkOf("192.0.2.7"), "192.0.2.7");
    assert.equal(networkOf("2001:db8:1:2:3:4:5:6"), "2001:db8:1:2");
    assert.equal(networkOf("2001:db8:1:2::9"), "2001:db8:1:2");
    assert.equal(networkOf("2001:db8::9"), networkOf("2001:db8::1:0:0:0"));
    assert.notEqual(networkOf("2001:db8::9"), networkOf("2001:db8:0:1::9"));
    assert.equal(networkOf("::1"), "0:0:0:0");
  });

  it("lose the oldest connection of the one that has most", () => {
    const connections = ["agent", "flood", "agent", "flood", "flood"].map(
      (address, id) => ({ address, id }),
    );
    const addressOf = ({ address }: { address: string }) => address;
    assert.equal(oldestOfLargestNetwork(connections, addressOf)?.id, 1);
    assert.equal(oldestOfLargestNetwork([], addressOf), undefined);
  });
});
