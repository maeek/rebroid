import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  allowsBroadInternetAccess,
  assertCompatibleEgress,
  EGRESS_ROUTE_TABLE_MAX,
  EGRESS_ROUTE_TABLE_MIN,
  egressChainName,
  egressRouteTable,
  firewallChainName,
  normalizeIpv4Cidr,
  parseAllowCidrs,
  validatePolicies,
  validatePolicy,
} from "./policy";

describe("firewall policy core", () => {
  it("normalizes IPv4 CIDRs and filters JSON allowlists", () => {
    assert.equal(normalizeIpv4Cidr("10.0.0.5"), "10.0.0.5/32");
    assert.equal(normalizeIpv4Cidr("10.0.0.0/24"), "10.0.0.0/24");
    assert.equal(normalizeIpv4Cidr("10.0.0.0/99"), null);
    assert.deepEqual(parseAllowCidrs('["10.0.0.5", "bad"]'), ["10.0.0.5/32"]);
  });

  it("requires exactly one decimal prefix when a slash is present", () => {
    for (const invalid of [
      "192.0.2.0/",
      "192.0.2.0/24/1",
      "192.0.2.0/2e1",
      "192.0.2.0/-1",
    ]) {
      assert.equal(normalizeIpv4Cidr(invalid), null);
    }
    for (let prefix = 0; prefix <= 32; prefix++) {
      const cidr = "192.0.2.0/" + prefix;
      assert.equal(normalizeIpv4Cidr(cidr), cidr);
    }
  });

  it("creates stable firewall chain names for agent rules", () => {
    const id = "12345678-1234-1234-1234-123456789abc";
    const chain = firewallChainName(id);
    assert.equal(chain, "RB_APP_1234567812341234");
    assert.ok(
      chain.length < 29,
      "iptables chain names must fit the compatibility limit",
    );
  });

  it("validates and deduplicates policies", () => {
    const policy = validatePolicy("app-1", {
      containerId: "abc123",
      containerIp: "172.18.0.2",
      enabled: true,
      allowCidrs: ["10.0.0.0/8", "10.0.0.0/8"],
      generation: 1,
    });
    assert.deepEqual(policy.allowCidrs, ["10.0.0.0/8"]);
    assert.throws(
      () =>
        validatePolicy("app-1", {
          containerId: "abc123",
          containerIp: "172.18.0.2",
          allowCidrs: ["10.0.0.5"],
          generation: 1,
        }),
      /Only IPv4/,
    );
    assert.throws(
      () =>
        validatePolicy("app-1", {
          containerId: "abc123",
          containerIp: "172.18.0.2",
          allowCidrs: ["::/0"],
          generation: 1,
        }),
      /Only IPv4/,
    );
  });

  it("keeps the internet-only flag only when it is set", () => {
    const base = {
      containerId: "abc123",
      containerIp: "172.18.0.2",
      allowCidrs: ["172.18.0.1/32"],
      generation: 1,
    };
    assert.equal(
      validatePolicy("app-1", { ...base, allowInternet: true }).allowInternet,
      true,
    );
    assert.equal(
      "allowInternet" in
        validatePolicy("app-1", { ...base, allowInternet: false }),
      false,
    );
    assert.throws(
      () => validatePolicy("app-1", { ...base, allowInternet: "yes" }),
      /Invalid policy flags/,
    );
    assert.throws(
      () =>
        validatePolicy("startup-app-1", {
          containerId: "token",
          containerIp: "172.18.0.0/16",
          allowCidrs: [],
          allowInternet: true,
          generation: 1,
          startup: true,
        }),
      /Invalid startup policy/,
    );
  });

  it("keeps the host block only when it is set, also for a startup policy", () => {
    const base = {
      containerId: "abc123",
      containerIp: "172.18.0.2",
      allowCidrs: ["172.18.0.1/32"],
      generation: 1,
    };
    const startup = {
      containerId: "token",
      containerIp: "172.18.0.0/28",
      allowCidrs: [],
      generation: 1,
      startup: true,
    };
    for (const body of [base, startup]) {
      assert.equal(
        validatePolicy("app-1", { ...body, blockHost: true }).blockHost,
        true,
      );
      assert.equal("blockHost" in validatePolicy("app-1", body), false);
      assert.equal(
        "blockHost" in validatePolicy("app-1", { ...body, blockHost: false }),
        false,
      );
      for (const blockHost of ["yes", 1, null]) {
        assert.throws(
          () => validatePolicy("app-1", { ...body, blockHost }),
          /Invalid policy flags/,
        );
      }
    }
  });

  it("validates authoritative policy lists", () => {
    assert.throws(() => validatePolicies({}), /Invalid policy list/);
    const policies = validatePolicies({
      policies: [
        {
          applicationId: "app-1",
          containerId: "abc123",
          containerIp: "172.18.0.2",
          allowCidrs: ["10.0.0.0/8"],
          generation: 2,
        },
      ],
    });
    assert.equal(policies.get("app-1")?.generation, 2);
  });

  it("detects broad internet coverage", () => {
    assert.equal(allowsBroadInternetAccess(["0.0.0.0/0"]), true);
    assert.equal(allowsBroadInternetAccess(["10.0.0.0/8"]), false);
    assert.equal(allowsBroadInternetAccess(["0.0.0.0/1"]), true);
    assert.equal(allowsBroadInternetAccess(["1.0.0.0/17", "8.0.0.0/17"]), true);
    assert.equal(
      allowsBroadInternetAccess(["1.0.0.0/17", "1.0.0.0/18"]),
      false,
    );
  });

  describe("egress routing", () => {
    const routed = (applicationId: string, egress: Record<string, unknown>) =>
      ({
        applicationId,
        containerId: `${applicationId}-container`,
        containerIp: "172.18.0.2",
        allowCidrs: [],
        generation: 1,
        egress: {
          gatewayIp: "172.30.0.2",
          egressBridge: "rbeg0",
          sourceBridge: `br-${applicationId}`,
          table: 52000,
          ...egress,
        },
      }) as const;

    it("keeps a valid egress section, also for an unrestricted policy", () => {
      const { applicationId, ...body } = routed("app-1", {});
      const policy = validatePolicy(applicationId, {
        ...body,
        enabled: false,
      });
      assert.equal(policy.enabled, false);
      assert.deepEqual(policy.egress, {
        gatewayIp: "172.30.0.2",
        egressBridge: "rbeg0",
        sourceBridge: "br-app-1",
        table: 52000,
      });
      const { egress: _egress, ...direct } = body;
      assert.equal("egress" in validatePolicy(applicationId, direct), false);
    });

    it("rejects malformed egress sections", () => {
      for (const egress of [
        { gatewayIp: "172.30.0.2/32" },
        { gatewayIp: "300.1.1.1" },
        { gatewayIp: 1 },
        { egressBridge: "bridge-name-too-long" },
        { egressBridge: "br 0" },
        { sourceBridge: ".." },
        { sourceBridge: "rbeg0" },
        { table: EGRESS_ROUTE_TABLE_MIN - 1 },
        { table: EGRESS_ROUTE_TABLE_MAX + 1 },
        { table: 52000.5 },
        { table: "52000" },
      ]) {
        const { applicationId, ...body } = routed("app-1", egress);
        assert.throws(
          () => validatePolicy(applicationId, body),
          /Invalid egress route/,
          JSON.stringify(egress),
        );
      }
      assert.throws(
        () =>
          validatePolicy("app-1", {
            ...routed("app-1", {}),
            egress: "rbeg0",
          }),
        /Invalid egress route/,
      );
    });

    it("never routes a startup guard", () => {
      assert.throws(
        () =>
          validatePolicy("startup-app-1", {
            ...routed("startup-app-1", {}),
            containerIp: "172.18.0.0/24",
            startup: true,
          }),
        /Invalid startup policy/,
      );
    });

    it("rejects policies whose gateway tables or bridges disagree", () => {
      const list = (...egress: Record<string, unknown>[]) => ({
        policies: egress.map((section, index) =>
          routed(`app-${index}`, section),
        ),
      });
      assert.equal(validatePolicies(list({}, {})).size, 2);
      assert.equal(
        validatePolicies(
          list(
            {},
            { table: 52001, egressBridge: "rbeg1", gatewayIp: "172.31.0.2" },
          ),
        ).size,
        2,
      );
      for (const conflicting of [
        { gatewayIp: "172.30.0.3" },
        { egressBridge: "rbeg1" },
        { table: 52001 },
      ]) {
        assert.throws(
          () => validatePolicies(list({}, conflicting)),
          /Conflicting egress route/,
          JSON.stringify(conflicting),
        );
      }
    });

    it("lets devices share a gateway but not a table with another gateway", () => {
      const held = validatePolicy("app-1", routed("app-1", {}));
      const sharing = validatePolicy("app-2", routed("app-2", {}));
      assert.doesNotThrow(() => assertCompatibleEgress([held, sharing]));
      const other = validatePolicy("app-2", routed("app-2", { table: 52001 }));
      assert.throws(
        () => assertCompatibleEgress([held, other]),
        /Conflicting egress route/,
      );
    });

    it("names gateway tables and per-device egress chains in the owned ranges", () => {
      assert.equal(egressRouteTable(0), 52000);
      assert.equal(egressRouteTable(999), 52999);
      assert.throws(() => egressRouteTable(1000), RangeError);
      assert.equal(
        egressChainName("12345678-1234-1234-1234-123456789abc"),
        "RB_EG_1234567812341234",
      );
    });
  });
});
