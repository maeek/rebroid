import { it, expect, vi, type Mock } from 'vitest';
import { SubnetInUseError } from '../../contracts/managed-containers.port';
import { createSubnetNetwork } from './create-subnet-network';

const owner = { kind: 'container-workspace', id: 'workspace-1' };
const network = {
  name: 'rebroid-workspace-1',
  subnet: '10.213.0.16/28',
  gateway: '10.213.0.17',
};

const create = (createNetwork: Mock) => {
  const mutate = vi.fn((operation: () => Promise<unknown>) => operation());
  const engine = {
    docker: { createNetwork },
    mutate,
    labels: ({ kind, id }: typeof owner, component: string) => ({
      kind,
      id,
      component,
    }),
    errorMessage: (error: Error) => error.message,
  };
  return {
    mutate,
    created: createSubnetNetwork(engine as never, owner, network),
  };
};

it('creates a labelled IPv4 bridge network with exactly the given subnet', async () => {
  const createNetwork = vi.fn().mockResolvedValue({ id: 'network-1' });
  const { created, mutate } = create(createNetwork);

  await expect(created).resolves.toEqual({ id: 'network-1' });
  expect(createNetwork).toHaveBeenCalledTimes(1);
  expect(createNetwork).toHaveBeenCalledWith({
    Name: 'rebroid-workspace-1',
    Driver: 'bridge',
    Internal: false,
    CheckDuplicate: true,
    EnableIPv6: false,
    Labels: {
      kind: 'container-workspace',
      id: 'workspace-1',
      component: 'network',
    },
    IPAM: {
      Driver: 'default',
      Config: [{ Subnet: '10.213.0.16/28', Gateway: '10.213.0.17' }],
    },
  });
  expect(mutate).toHaveBeenCalledWith(
    expect.any(Function),
    'Create network rebroid-workspace-1',
    { resources: ['network:rebroid-workspace-1'] },
  );
});

it.each([
  '(HTTP code 403) unexpected - Pool overlaps with other one on this address space',
  'cannot create network a: conflicts with network b: networks have overlapping IPv4',
  'subnet 10.213.0.16/28 is already used on the host or by another config',
])('tells a taken subnet apart: %s', async (message) => {
  const refused = new Error(message);
  const { created } = create(vi.fn().mockRejectedValue(refused));

  const error: unknown = await created.catch((failure: unknown) => failure);
  expect(error).toBeInstanceOf(SubnetInUseError);
  expect(error).toMatchObject({ subnet: '10.213.0.16/28', cause: refused });
});

it.each([
  'network with name rebroid-workspace-1 already exists',
  'network name rebroid-workspace-1 already used: network already exists',
  'connect ECONNREFUSED /var/run/docker.sock',
])('passes every other failure on: %s', async (message) => {
  const failure = new Error(message);
  const { created } = create(vi.fn().mockRejectedValue(failure));
  await expect(created).rejects.toBe(failure);
});
