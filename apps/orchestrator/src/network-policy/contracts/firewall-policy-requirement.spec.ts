import { describe, it, expect } from 'vitest';
import { requiresFirewallPolicy } from './firewall-policy-requirement';

describe('requiresFirewallPolicy', () => {
  it('requires a policy for restricted or routed devices only', () => {
    expect(
      requiresFirewallPolicy({
        networkPolicyEnabled: true,
        egressGatewayId: null,
      }),
    ).toBe(true);
    expect(
      requiresFirewallPolicy({
        networkPolicyEnabled: false,
        egressGatewayId: 'gateway',
      }),
    ).toBe(true);
    expect(
      requiresFirewallPolicy({
        networkPolicyEnabled: false,
        egressGatewayId: null,
      }),
    ).toBe(false);
  });

  it('requires a policy for a runtime that may not reach Rebroid', () => {
    const open = { networkPolicyEnabled: false, egressGatewayId: null };
    expect(requiresFirewallPolicy({ ...open, reachesRebroid: false })).toBe(
      true,
    );
    expect(requiresFirewallPolicy({ ...open, reachesRebroid: true })).toBe(
      false,
    );
  });
});
