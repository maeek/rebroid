import { describe, it, expect } from 'vitest';
import {
  blueprintOf,
  generatedMachineName,
  parseMachineName,
  parseRecipe,
  RecipeError,
} from './machine-recipe';

const pool = '11111111-1111-1111-1111-111111111111';

const recipe = (overrides: Record<string, unknown> = {}) => ({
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
  disk: {
    kind: 'new',
    poolUuid: pool,
    sizeBytes: 20 * 1024 ** 3,
    format: 'qcow2',
  },
  cdrom: { poolUuid: pool, volume: 'ubuntu.iso' },
  network: { kind: 'network', name: 'default' },
  autostart: false,
  ...overrides,
});

const fieldOf = (read: () => unknown) => {
  try {
    read();
  } catch (error) {
    if (error instanceof RecipeError) return error.field;
    throw error;
  }
  return null;
};

describe('parseRecipe', () => {
  it('keeps a fixed address and MAC for a machine, never for a template', () => {
    const network = {
      kind: 'network',
      name: 'default',
      mac: '52:54:00:AA:bb:01',
      fixedIp: '192.168.122.50',
    };
    expect(
      parseRecipe(recipe({ network }), { forTemplate: false }).network,
    ).toEqual({ ...network, mac: '52:54:00:aa:bb:01' });
    expect(
      fieldOf(() => parseRecipe(recipe({ network }), { forTemplate: true })),
    ).toBe('network.mac');
    expect(
      fieldOf(() =>
        parseRecipe(
          recipe({ network: { ...network, mac: '01:00:5e:00:00:01' } }),
          { forTemplate: false },
        ),
      ),
    ).toBe('network.mac');
    expect(
      fieldOf(() =>
        parseRecipe(
          recipe({
            network: { kind: 'bridge', name: 'br0', fixedIp: '10.0.0.5' },
          }),
          { forTemplate: false },
        ),
      ),
    ).toBe('network.fixedIp');
    expect(
      fieldOf(() =>
        parseRecipe(recipe({ network: { ...network, fixedIp: '300.1.1.1' } }), {
          forTemplate: false,
        }),
      ),
    ).toBe('network.fixedIp');
  });

  it('reads a complete recipe', () => {
    expect(parseRecipe(recipe(), { forTemplate: false })).toMatchObject({
      osPreset: 'ubuntu',
      disk: { kind: 'new', sizeBytes: 20 * 1024 ** 3 },
    });
  });

  it('names the field that is wrong', () => {
    expect(
      fieldOf(() => parseRecipe(recipe({ vcpus: 0 }), { forTemplate: false })),
    ).toBe('vcpus');
    expect(
      fieldOf(() =>
        parseRecipe(recipe({ osPreset: 'beos' }), { forTemplate: false }),
      ),
    ).toBe('osPreset');
    expect(
      fieldOf(() =>
        parseRecipe(
          recipe({ disk: { kind: 'clone', poolUuid: pool, mode: 'copy' } }),
          {
            forTemplate: false,
          },
        ),
      ),
    ).toBe('disk.from');
  });

  it.each<[Record<string, unknown>, string, string]>([
    [{ osPreset: 'beos' }, 'osPreset', 'Expected a known operating system.'],
    [{ clock: 'moon' }, 'clock', 'Expected one of utc, localtime.'],
    [{ vcpus: 1.5 }, 'vcpus', 'Expected a whole number from 1 to 512.'],
    [{ vcpus: 513 }, 'vcpus', 'Expected a whole number from 1 to 512.'],
    [{ tpm: 'yes' }, 'tpm', 'Expected true or false.'],
    [{ disk: 'big' }, 'disk', 'Expected an object.'],
    [
      { disk: { kind: 'tape' } },
      'disk.kind',
      'Expected one of new, clone, existing.',
    ],
    [
      { disk: { kind: 'existing', poolUuid: 'x' } },
      'disk.poolUuid',
      'Expected a UUID.',
    ],
    [
      { cdrom: { poolUuid: pool, volume: 7 } },
      'cdrom.volume',
      'Expected a volume name.',
    ],
    [
      {
        network: { kind: 'network', name: 'default', mac: '01:00:5e:00:00:01' },
      },
      'network.mac',
      'Expected a unicast MAC address such as 52:54:00:12:34:56.',
    ],
    [
      { vcpus: 0, autostart: 1 },
      'vcpus',
      'Expected a whole number from 1 to 512.',
    ],
  ])('says what is wrong with %j', (overrides, field, message) => {
    expect(() =>
      parseRecipe(recipe(overrides), { forTemplate: false }),
    ).toThrow(expect.objectContaining({ field, message }));
  });

  it('refuses what is not a recipe at all', () => {
    expect(() => parseRecipe([], { forTemplate: false })).toThrow(
      expect.objectContaining({
        field: 'recipe',
        message: 'Expected an object.',
      }),
    );
  });

  it('drops unknown fields and reads what is left out as null', () => {
    const shouted = 'ABCDEF00-1111-1111-1111-111111111111';
    const parsed = parseRecipe(
      recipe({
        disk: {
          kind: 'clone',
          poolUuid: shouted,
          from: { poolUuid: pool, volume: 'base.qcow2' },
          mode: 'copy',
        },
        cdrom: undefined,
        network: { kind: 'network', name: 'default', mac: '' },
        colour: 'red',
      }),
      { forTemplate: false },
    );
    expect(parsed).toMatchObject({
      disk: { poolUuid: shouted.toLowerCase(), sizeBytes: null },
      cdrom: null,
      network: { mac: null, fixedIp: null },
    });
    expect(parsed).not.toHaveProperty('colour');
  });

  it('keeps templates from sharing one existing disk between machines', () => {
    const shared = recipe({
      disk: { kind: 'existing', poolUuid: pool, volume: 'golden.qcow2' },
    });
    expect(parseRecipe(shared, { forTemplate: false }).disk?.kind).toBe(
      'existing',
    );
    expect(fieldOf(() => parseRecipe(shared, { forTemplate: true }))).toBe(
      'disk.kind',
    );
  });

  it.each(['My Disk.iso', 'br:0', 'unit:0:0:1', '-old & "new".img', 'żółw'])(
    'uses what exists on the host under the name %s',
    (name) => {
      const parsed = parseRecipe(
        recipe({
          disk: { kind: 'existing', poolUuid: pool, volume: name },
          cdrom: { poolUuid: pool, volume: name },
          network: { kind: 'network', name },
        }),
        { forTemplate: false },
      );
      expect(parsed).toMatchObject({
        disk: { volume: name },
        cdrom: { volume: name },
        network: { name },
      });
    },
  );

  it.each([
    '',
    ' ',
    '.',
    '..',
    '../secret',
    'a/b',
    'a\nb',
    'a\0',
    'x'.repeat(256),
  ])('refuses %j as the name of a volume or network', (name) => {
    const read = (overrides: Record<string, unknown>) =>
      fieldOf(() => parseRecipe(recipe(overrides), { forTemplate: false }));
    expect(read({ cdrom: { poolUuid: pool, volume: name } })).toBe(
      'cdrom.volume',
    );
    expect(read({ network: { kind: 'network', name } })).toBe('network.name');
  });

  it('takes a bridge with a colon but not with a space', () => {
    const read = (name: string) =>
      fieldOf(() =>
        parseRecipe(recipe({ network: { kind: 'bridge', name } }), {
          forTemplate: false,
        }),
      );
    expect(read('br:0')).toBeNull();
    expect(read('br 0')).toBe('network.name');
  });

  it('needs a disk or an installation image', () => {
    expect(
      fieldOf(() =>
        parseRecipe(recipe({ disk: null, cdrom: null }), {
          forTemplate: false,
        }),
      ),
    ).toBe('disk');
  });
});

describe('blueprintOf', () => {
  it('names the new disk after the machine', () => {
    const blueprint = blueprintOf(
      parseRecipe(recipe(), { forTemplate: false }),
      'web-01',
      'uuid',
    );
    expect(blueprint.disks).toEqual([
      {
        kind: 'new',
        poolUuid: pool,
        sizeBytes: 20 * 1024 ** 3,
        format: 'qcow2',
        volume: 'web-01.qcow2',
      },
    ]);
    expect(blueprint.osId).toBe('http://ubuntu.com/ubuntu/24.04');
  });
});

describe('machine names', () => {
  it('accepts libvirt names and refuses others', () => {
    expect(parseMachineName('web-01')).toBe('web-01');
    expect(() => parseMachineName('-web')).toThrow(RecipeError);
    expect(() => parseMachineName('web 01')).toThrow(RecipeError);
  });

  it('makes a libvirt name from a display name', () => {
    expect(generatedMachineName('Mój Komputer!', 'abc123')).toBe(
      'moj-komputer-abc123',
    );
    expect(generatedMachineName('Łódź', 'abc123')).toBe('lodz-abc123');
    expect(generatedMachineName('???', 'abc123')).toBe('vm-abc123');
  });
});
