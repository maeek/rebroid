import { describe, it, expect, vi } from 'vitest';
import {
  missingDeviceRuntime,
  type DeviceRuntimeRef,
} from '../../../device-runtime/contracts/device-runtime-observation.port';
import {
  androidKind,
  belongsTo,
  isRuntimeOf,
  resourceLabels,
  type ManagedOwner,
} from '../../../docker/contracts/resource-labels';
import { NetworkPolicyRuntimeService } from '../../../network-policy/services/network-policy-runtime.service';
import { NetworkPolicyService } from '../../../network-policy/services/network-policy.service';
import { AndroidApplication } from '../../android-application.entity';

/**
 * A stored device has a `kind` of its own, which is not the kind of machine on
 * the labels. These use the entity, because a plain object would not have it.
 */
const device = (overrides: Partial<AndroidApplication> = {}) =>
  Object.assign(new AndroidApplication(), {
    id: 'app-1',
    containerId: 'container-1',
    networkName: 'rebroid-net-app-1',
    networkPolicyEnabled: true,
    networkPolicyAllowCidrs: '[]',
    networkPolicyAllowInternet: true,
    networkPolicyRevision: 1,
    egressGatewayId: null,
    networkIp: '172.20.0.2',
    ...overrides,
  });

const setup = (kindLabel: Record<string, string>) => {
  const labels = (component: string) => ({
    [resourceLabels.managed]: 'true',
    [resourceLabels.reference]: 'app-1',
    [resourceLabels.component]: component,
    ...kindLabel,
  });
  /** Answers only the owner on the labels, as the engine's own reads do. */
  const ofOwner = (answer: string) => async (owner: ManagedOwner) => {
    if (!belongsTo(labels('network'), owner))
      throw new Error(`The network is not one of ${owner.kind} ${owner.id}.`);
    return answer;
  };
  const networks = {
    getManagedIpv4Subnet: ofOwner('172.20.0.0/16'),
    getDeviceFixedIp: ofOwner('172.20.0.2'),
    getOrchestratorIp: async () => '172.20.128.1',
    getNetworkGateway: async () => '172.20.0.1',
  };
  const observe = async ({ kind, applicationId }: DeviceRuntimeRef) => ({
    ...missingDeviceRuntime,
    exists: true,
    identityVerified: isRuntimeOf(labels('runtime'), {
      kind: kind ?? androidKind,
      id: applicationId,
    }),
    address: '172.20.0.2',
  });

  const agent = { apply: vi.fn().mockResolvedValue({ status: 'applied' }) };
  const service = new NetworkPolicyService(
    { get: () => undefined } as never,
    new NetworkPolicyRuntimeService({ observe }),
    networks as never,
    { getSidecarIp: async () => null } as never,
    agent as never,
    { isEnabled: () => true, assertEnabled: () => undefined } as never,
    {
      resolveEgressSection: async () => ({
        gatewayId: 'gateway-nl',
        gatewayIp: '172.30.0.2',
        egressBridge: 'rbeg0',
        table: 52000,
      }),
      describeGateways: async () => new Map(),
    } as never,
    { getBridgeInterface: async () => 'br-app1' } as never,
    [],
  );
  return { service, agent };
};

describe.each([
  ['labelled as Android', { [resourceLabels.kind]: 'android' }],
  ['from before the kind label', {}],
])('the firewall of a stored device, on resources %s', (_case, kindLabel) => {
  it('guards the network of the device before it starts', async () => {
    const { service, agent } = setup(kindLabel);

    await service.guardStartup(device());

    expect(agent.apply).toHaveBeenCalledWith(
      'startup-app-1',
      expect.objectContaining({ containerIp: '172.20.0.0/16', startup: true }),
    );
  });

  it('installs the full policy of a routed device before it starts', async () => {
    const { service, agent } = setup(kindLabel);

    await service.guardStartup(device({ egressGatewayId: 'gateway-nl' }));

    expect(agent.apply).toHaveBeenCalledWith(
      'app-1',
      expect.objectContaining({ containerIp: '172.20.0.2' }),
    );
  });

  it('applies the policy to the running container', async () => {
    const { service, agent } = setup(kindLabel);

    await expect(service.apply(device(), 100)).resolves.toMatchObject({
      status: 'applied',
    });
    expect(agent.apply).toHaveBeenCalledWith(
      'app-1',
      expect.objectContaining({ containerIp: '172.20.0.2' }),
    );
  });
});
