import { describe, it, expect, vi } from 'vitest';
import type { MachineMetadataStore } from '../metadata/machine-metadata.store';
import type { MachineTemplate } from '../persistence/machine-template.entity';
import type { MachineTemplateRepository } from '../persistence/machine-template.repository';
import type { Caller } from '../scope/caller';
import { MachineTemplatesService } from './machine-templates.service';
import { openZones } from '../../zones/testing/open-zones';

const admin: Caller = { userId: 'admin', scope: 'all' };
const input = {
  name: 'Lab',
  hostId: 'a',
  enabled: true,
  recipe: {
    osPreset: 'ubuntu',
    vcpus: 2,
    memoryMib: 4096,
    firmware: 'uefi',
    tpm: false,
    cpuMode: 'host-passthrough',
    diskBus: 'virtio',
    nicModel: 'virtio',
    video: 'virtio',
    sound: false,
    guestAgent: true,
    clock: 'utc',
    hyperv: false,
    disk: null,
    cdrom: {
      poolUuid: '11111111-1111-1111-1111-111111111111',
      volume: 'ubuntu.iso',
    },
    network: null,
    autostart: false,
  },
};

describe('MachineTemplatesService', () => {
  it('stores no description and no limit when a request leaves them out', async () => {
    const save = vi.fn((template: MachineTemplate) =>
      Promise.resolve(template),
    );
    const templates = new MachineTemplatesService(
      { save } as unknown as MachineTemplateRepository,
      { all: () => [] } as unknown as MachineMetadataStore,
      openZones(),
    );
    const none = { description: '', maxPerUser: null };

    const { id } = await templates.create(admin, {
      ...input,
      description: 'For the lab',
      maxPerUser: 2,
    });
    await templates.update(admin, id, input);
    await templates.create(admin, input);

    expect(save.mock.calls.map(([template]) => template)).toEqual([
      expect.objectContaining({ description: 'For the lab', maxPerUser: 2 }),
      expect.objectContaining({ id, ...none }),
      expect.objectContaining(none),
    ]);
  });
});
