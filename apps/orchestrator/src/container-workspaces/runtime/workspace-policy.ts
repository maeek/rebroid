import type { NetworkPolicyTarget } from '../../network-policy/contracts/network-policy-targets.port';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { workspaceKind } from '../workspace-kind';

/** The private ranges of a LAN. Link-local addresses stay blocked, because clouds serve credentials there. */
const lanCidrs = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'];

/** Internet yes; Rebroid and the host never; the local network only when the deployment allows it. */
export const workspacePolicyTarget = (
  {
    address,
    containerId,
    id,
    networkName,
  }: Pick<ContainerWorkspace, 'address' | 'containerId' | 'id' | 'networkName'>,
  allowLan: boolean,
): NetworkPolicyTarget => ({
  id,
  kind: workspaceKind,
  containerId,
  networkName,
  networkIp: address,
  networkPolicyEnabled: true,
  networkPolicyAllowInternet: true,
  networkPolicyAllowCidrs: JSON.stringify(allowLan ? lanCidrs : []),
  networkPolicyRevision: 0,
  egressGatewayId: null,
  reachesRebroid: false,
  runsWithoutFirewall: allowLan,
});
