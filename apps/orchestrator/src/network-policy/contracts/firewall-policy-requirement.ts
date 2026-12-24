/**
 * A restricted device, one routed through an egress gateway, and a runtime that
 * may not reach Rebroid need a host firewall policy; without one they are
 * unprotected or would go out directly.
 */
export const requiresFirewallPolicy = (app: {
  networkPolicyEnabled: boolean;
  egressGatewayId: string | null;
  reachesRebroid?: boolean;
}) =>
  app.networkPolicyEnabled ||
  Boolean(app.egressGatewayId) ||
  app.reachesRebroid === false;
