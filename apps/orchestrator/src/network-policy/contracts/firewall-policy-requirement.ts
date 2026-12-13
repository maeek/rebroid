/**
 * A restricted device, or one routed through an egress gateway, needs a host
 * firewall policy; without one it is unprotected or would go out directly.
 */
export const requiresFirewallPolicy = (app: {
  networkPolicyEnabled: boolean;
  egressGatewayId: string | null;
}) => app.networkPolicyEnabled || Boolean(app.egressGatewayId);
