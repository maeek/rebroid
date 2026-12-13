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
});
