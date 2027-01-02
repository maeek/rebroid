import {
  PRIVATE_NETWORK_CIDRS,
  parseAllowCidrs,
} from '@rebroid/core/firewall/policy';
import { workspaceKind } from '@rebroid/core/container-workspaces/naming';
import type { NetworkPolicyTarget } from '../../network-policy/contracts/network-policy-targets.port';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';

/** What a workspace may connect to. */
export type WorkspaceNetwork = Pick<
  ContainerWorkspace,
  'allowCidrs' | 'allowInternet' | 'egressGatewayId'
>;

/** A workspace whose template sets nothing about the network. */
export const defaultNetwork: WorkspaceNetwork = {
  allowInternet: true,
  allowCidrs: '[]',
  egressGatewayId: null,
};

/**
 * Whether a workspace may only run behind its firewall policy. The one that
 * may run without has nothing to lose: the deployment opens the local network,
 * and its template neither limits nor routes its traffic.
 */
export const needsFirewall = (
  { allowInternet, allowCidrs, egressGatewayId }: WorkspaceNetwork,
  allowLan: boolean,
) =>
  !allowLan ||
  !allowInternet ||
  egressGatewayId !== null ||
  parseAllowCidrs(allowCidrs).length > 0;

/**
 * Rebroid and the host never; the internet and local networks as the template
 * says. A deployment that opens the local network adds all of it, except for
 * traffic that a template keeps off the internet or sends through a gateway.
 */
export const workspacePolicyTarget = (
  {
    address,
    containerId,
    id,
    networkName,
    ...network
  }: Pick<
    ContainerWorkspace,
    'address' | 'containerId' | 'id' | 'networkName'
  > &
    WorkspaceNetwork,
  allowLan: boolean,
): NetworkPolicyTarget => {
  const { allowInternet, allowCidrs, egressGatewayId } = network;
  const opensLan = allowLan && allowInternet && egressGatewayId === null;
  return {
    id,
    machineKind: workspaceKind,
    containerId,
    networkName,
    networkIp: address,
    networkPolicyEnabled: true,
    networkPolicyAllowInternet: allowInternet,
    networkPolicyAllowCidrs: opensLan
      ? JSON.stringify(PRIVATE_NETWORK_CIDRS)
      : allowCidrs,
    networkPolicyRevision: 0,
    egressGatewayId,
    reachesRebroid: false,
    runsWithoutFirewall: !needsFirewall(network, allowLan),
  };
};
