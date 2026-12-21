import type { LibvirtMachineInsightsPort } from '../../libvirt/contracts/libvirt-machine-insights';
import type { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { MachineInsightsService } from './machine-insights.service';

const ref = { hostId: 'a', uuid: 'a0000000-0000-4000-8000-000000000001' };
const owner = { userId: 'alice', scope: 'owner' as const };
const admin = { userId: 'admin', scope: 'all' as const };

const port: LibvirtMachineInsightsPort = {
  pendingChanges: async () => ({
    running: true,
    changes: [
      {
        scope: 'setting',
        id: 'setting:processor',
        area: 'processor',
        change: 'changed',
        fields: [
          { name: 'vcpus', running: '2', next: '4' },
          { name: 'cpuset', running: '', next: '0-3' },
        ],
      },
      {
        scope: 'setting',
        id: 'setting:processor-only-pinning',
        area: 'processor',
        change: 'changed',
        fields: [{ name: 'cpuset', running: '', next: '0-3' }],
      },
      {
        scope: 'setting',
        id: 'setting:boot',
        area: 'boot',
        change: 'changed',
        fields: [{ name: 'menu', running: 'no', next: 'yes' }],
      },
      {
        scope: 'device',
        id: 'disk:vdb',
        kind: 'disk',
        summary: 'vdb',
        change: 'added',
        fields: [],
      },
      {
        scope: 'device',
        id: 'tpm:0',
        kind: 'tpm',
        summary: 'tpm',
        change: 'added',
        fields: [],
      },
    ],
    xml: { running: '<domain/>', next: '<domain/>' },
  }),
  compatibility: async () => {
    throw new Error('not used');
  },
  health: async () => ({
    running: true,
    disks: [],
    memory: null,
    messages: [{ kind: 'tainting', text: 'custom-argv' }],
    pendingChanges: 0,
  }),
  guest: async () => {
    throw new Error('not used');
  },
};

const model = { isVisible: () => true } as unknown as InventoryReadModel;
const service = new MachineInsightsService(port, model);

describe('MachineInsightsService', () => {
  it('gives an owner only resource fields and the devices their editor shows', async () => {
    const { changes, xml } = await service.pendingChanges(owner, ref);
    expect(xml).toBeNull();

    expect(changes).toEqual([
      expect.objectContaining({
        id: 'setting:processor',
        fields: [{ name: 'vcpus', running: '2', next: '4' }],
      }),
      expect.objectContaining({ id: 'disk:vdb' }),
    ]);
  });

  it('gives administrators everything', async () => {
    expect((await service.pendingChanges(admin, ref)).changes).toHaveLength(5);
  });

  it('keeps hypervisor messages from owners', async () => {
    expect((await service.health(owner, ref)).messages).toEqual([]);
    expect((await service.health(admin, ref)).messages).toHaveLength(1);
  });

  it('treats a machine outside the caller’s scope as missing', async () => {
    const hidden = new MachineInsightsService(port, {
      isVisible: () => false,
    } as unknown as InventoryReadModel);

    await expect(hidden.health(owner, ref)).rejects.toMatchObject({
      kind: 'NotFound',
    });
  });
});
