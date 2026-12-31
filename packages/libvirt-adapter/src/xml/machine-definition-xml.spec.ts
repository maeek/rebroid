import { describe, it, expect } from 'vitest';
import {
  definitionRevision,
  editDefinitionXml,
  readDefinitionXml,
} from './machine-definition-xml';

const domain = `<domain type='kvm'>
  <name>web</name>
  <uuid>a0000000-0000-4000-8000-000000000001</uuid>
  <memory unit='KiB'>2097152</memory>
  <currentMemory unit='KiB'>2097152</currentMemory>
  <vcpu placement='static'>2</vcpu>
  <devices>
    <disk type='file' device='disk'>
      <driver name='qemu' type='qcow2'/>
      <source file='/var/lib/libvirt/images/web.qcow2'/>
      <target dev='vda' bus='virtio'/>
      <address type='pci' domain='0x0000' bus='0x04' slot='0x00' function='0x0'/>
    </disk>
    <interface type='network'>
      <mac address='52:54:00:aa:bb:cc'/>
      <source network='default'/>
      <model type='virtio'/>
    </interface>
    <graphics type='vnc' port='5900' autoport='no' listen='127.0.0.1' passwd='secret'>
      <listen type='address' address='127.0.0.1'/>
    </graphics>
  </devices>
</domain>`;

const edit = (change: Parameters<typeof editDefinitionXml>[1]) =>
  editDefinitionXml(domain, change);

describe('machine definition XML', () => {
  it('reads resources and devices without a console password', () => {
    const facts = readDefinitionXml(domain);

    expect(facts).toMatchObject({ vcpus: 2, memoryMiB: 2048 });
    expect(facts.devices.map(({ id, kind }) => [id, kind])).toEqual([
      ['disk:vda', 'disk'],
      ['interface:52:54:00:aa:bb:cc', 'interface'],
      ['graphics:0', 'graphics'],
    ]);
    expect(facts.devices[0].fields).toMatchObject({
      target: 'vda',
      bus: 'virtio',
      format: 'qcow2',
      sourceType: 'file',
      file: '/var/lib/libvirt/images/web.qcow2',
    });
    expect(facts.devices[2].fields).toMatchObject({
      type: 'vnc',
      listen: 'address',
      address: '127.0.0.1',
      port: 5900,
    });
    expect(JSON.stringify(facts)).not.toContain('secret');
    expect(facts.devices[0].xml.startsWith('<disk')).toBe(true);
  });

  it('hashes the definition', () => {
    expect(definitionRevision(domain)).toMatch(/^[0-9a-f]{64}$/);
    expect(definitionRevision(domain)).not.toBe(
      definitionRevision(`${domain}\n`),
    );
  });

  it('changes resources', () => {
    const { xml, errors } = edit({
      resources: { vcpus: 4, memoryMiB: 4096 },
      devices: [],
    });

    expect(errors).toEqual([]);
    const facts = readDefinitionXml(xml as string);
    expect(facts).toMatchObject({ vcpus: 4, memoryMiB: 4096 });
    expect(xml).toContain('<currentMemory unit="KiB">4194304<');
  });

  it('changes nothing when resources equal the current ones', () => {
    expect(
      edit({ resources: { vcpus: 2, memoryMiB: 2048 }, devices: [] }),
    ).toEqual({ xml: null, errors: [] });
  });

  it('refuses resources out of range', () => {
    expect(
      edit({ resources: { vcpus: 0, memoryMiB: 1 }, devices: [] }).errors,
    ).toEqual([
      { deviceId: null, field: 'vcpus', code: 'invalid' },
      { deviceId: null, field: 'memoryMiB', code: 'invalid' },
    ]);
  });

  it('updates a disk by fields and drops its address when the bus changes', () => {
    const { xml, errors } = edit({
      devices: [
        {
          op: 'update',
          id: 'disk:vda',
          fields: { bus: 'sata', readOnly: true },
        },
      ],
    });

    expect(errors).toEqual([]);
    const disk = readDefinitionXml(xml as string).devices[0];
    expect(disk.fields).toMatchObject({ bus: 'sata', readOnly: true });
    expect(xml).not.toContain('<address type="pci"');
  });

  it('sets and clears disk I/O limits and keeps other iotune settings', () => {
    const limited = edit({
      devices: [
        {
          op: 'update',
          id: 'disk:vda',
          fields: { readBytesSec: 52428800, totalIopsSec: 500 },
        },
      ],
    });
    expect(limited.errors).toEqual([]);
    expect(
      readDefinitionXml(limited.xml as string).devices[0].fields,
    ).toMatchObject({
      readBytesSec: 52428800,
      writeBytesSec: null,
      totalIopsSec: 500,
    });

    const withBurst = (limited.xml as string).replace(
      '</iotune>',
      '<read_bytes_sec_max>104857600</read_bytes_sec_max></iotune>',
    );
    const cleared = editDefinitionXml(withBurst, {
      devices: [
        {
          op: 'update',
          id: 'disk:vda',
          fields: { readBytesSec: null, totalIopsSec: null },
        },
      ],
    });
    expect(cleared.errors).toEqual([]);
    expect(cleared.xml).toContain(
      '<read_bytes_sec_max>104857600</read_bytes_sec_max>',
    );
    expect(cleared.xml).not.toContain('<read_bytes_sec>');

    const unlimited = editDefinitionXml(limited.xml as string, {
      devices: [
        {
          op: 'update',
          id: 'disk:vda',
          fields: { readBytesSec: null, totalIopsSec: null },
        },
      ],
    });
    expect(unlimited.xml).not.toContain('<iotune');
  });

  it('refuses a total I/O limit beside a directional one, and a limit that is not a positive count', () => {
    expect(
      edit({
        devices: [
          {
            op: 'update',
            id: 'disk:vda',
            fields: { totalBytesSec: 100, readBytesSec: 50, writeIopsSec: 0 },
          },
        ],
      }).errors,
    ).toEqual([
      { deviceId: 'disk:vda', field: 'writeIopsSec', code: 'invalid' },
      { deviceId: 'disk:vda', field: 'totalBytesSec', code: 'invalid' },
    ]);
  });

  it('adds a disk and escapes what it writes', () => {
    const { xml, errors } = edit({
      devices: [
        {
          op: 'add',
          clientId: 'draft-1',
          kind: 'disk',
          fields: { target: 'vdb', file: '/data/a&b.qcow2' },
        },
      ],
    });

    expect(errors).toEqual([]);
    expect(xml).toContain('file="/data/a&amp;b.qcow2"');
    const ids = readDefinitionXml(xml as string).devices.map(({ id }) => id);
    expect(ids).toContain('disk:vdb');
  });

  it('refuses invalid fields per field', () => {
    const { xml, errors } = edit({
      devices: [
        {
          op: 'add',
          clientId: 'd',
          kind: 'disk',
          fields: { target: 'bad target', file: 'relative', bus: 'floppy' },
        },
        { op: 'update', id: 'disk:vda', fields: { target: 'vdz', extra: 1 } },
        { op: 'update', id: 'interface:nope', fields: {} },
      ],
    });

    expect(xml).toBeNull();
    expect(errors).toEqual(
      expect.arrayContaining([
        { deviceId: 'd', field: 'target', code: 'invalid' },
        { deviceId: 'd', field: 'file', code: 'invalid' },
        { deviceId: 'd', field: 'bus', code: 'invalid' },
        { deviceId: 'disk:vda', field: 'target', code: 'immutable' },
        { deviceId: 'disk:vda', field: 'extra', code: 'unsupported' },
        { deviceId: 'interface:nope', field: null, code: 'not_found' },
      ]),
    );
  });

  it('requires the fields a source needs', () => {
    const { errors } = edit({
      devices: [{ op: 'add', kind: 'disk', fields: { target: 'vdb' } }],
    });

    expect(errors).toEqual([
      { deviceId: 'new:0', field: 'file', code: 'required' },
    ]);
  });

  it('refuses a duplicate target', () => {
    const { errors } = edit({
      devices: [
        {
          op: 'add',
          clientId: 'x',
          kind: 'disk',
          fields: { target: 'vda', file: '/a.img' },
        },
      ],
    });

    expect(errors).toEqual([
      { deviceId: 'x', field: 'target', code: 'duplicate' },
    ]);
  });

  it('adds an interface with a generated address and removes devices', () => {
    const { xml, errors } = edit({
      devices: [
        { op: 'add', kind: 'interface', fields: { network: 'isolated' } },
        { op: 'remove', id: 'graphics:0' },
      ],
    });

    expect(errors).toEqual([]);
    const devices = readDefinitionXml(xml as string).devices;
    expect(devices.filter(({ kind }) => kind === 'graphics')).toEqual([]);
    const added = devices.filter(({ kind }) => kind === 'interface')[1];
    expect(added.fields).toMatchObject({
      network: 'isolated',
      model: 'virtio',
    });
    expect(added.fields.mac).toMatch(/^52:54:00:[0-9a-f:]{8}$/);
  });

  it('switches graphics to a socket listener', () => {
    const { xml } = edit({
      devices: [
        { op: 'update', id: 'graphics:0', fields: { listen: 'socket' } },
      ],
    });

    const graphics = readDefinitionXml(xml as string).devices[2];
    expect(graphics.fields).toMatchObject({
      listen: 'socket',
      address: null,
      port: null,
    });
    // The password stays on the stored definition.
    expect(xml).toContain('passwd="secret"');
  });

  describe('XML fragments', () => {
    it('replaces a device and keeps its identity', () => {
      const { xml, errors } = edit({
        devices: [
          {
            op: 'update',
            id: 'disk:vda',
            xml: `<disk type='file' device='disk'><source file='/new.qcow2'/><target dev='vda' bus='sata'/></disk>`,
          },
        ],
      });

      expect(errors).toEqual([]);
      expect(readDefinitionXml(xml as string).devices[0].fields).toMatchObject({
        file: '/new.qcow2',
        bus: 'sata',
      });
    });

    it('refuses a changed kind or id, entities and malformed XML', () => {
      const result = edit({
        devices: [
          { op: 'update', id: 'disk:vda', xml: `<interface type='network'/>` },
          {
            op: 'update',
            id: 'interface:52:54:00:aa:bb:cc',
            xml: `<interface type='network'><mac address='52:54:00:00:00:02'/></interface>`,
          },
          {
            op: 'update',
            id: 'graphics:0',
            xml: `<!DOCTYPE graphics [<!ENTITY x "y">]><graphics type='vnc'/>`,
          },
        ],
      });

      expect(result.xml).toBeNull();
      expect(result.errors).toEqual([
        { deviceId: 'disk:vda', field: 'xml', code: 'kind_changed' },
        {
          deviceId: 'interface:52:54:00:aa:bb:cc',
          field: 'xml',
          code: 'id_changed',
        },
        { deviceId: 'graphics:0', field: 'xml', code: 'xml_invalid' },
      ]);
    });

    it('keeps the stored console password when the fragment has none', () => {
      const { xml } = edit({
        devices: [
          {
            op: 'update',
            id: 'graphics:0',
            xml: `<graphics type='vnc' port='5901' autoport='no' listen='127.0.0.1'><listen type='address' address='127.0.0.1'/></graphics>`,
          },
        ],
      });

      expect(xml).toContain('passwd="secret"');
      expect(readDefinitionXml(xml as string).devices[2].fields.port).toBe(
        5901,
      );
    });
  });

  it('refuses the same device twice and too many operations', () => {
    expect(
      edit({
        devices: [
          { op: 'remove', id: 'disk:vda' },
          { op: 'update', id: 'disk:vda', fields: { readOnly: true } },
        ],
      }).errors,
    ).toEqual([{ deviceId: 'disk:vda', field: null, code: 'duplicate' }]);
    expect(
      edit({
        devices: Array.from({ length: 65 }, () => ({
          op: 'remove' as const,
          id: 'disk:vda',
        })),
      }).errors,
    ).toEqual([{ deviceId: null, field: 'devices', code: 'limit' }]);
  });
});

describe('additional hardware', () => {
  it('edits the intended device when removing a sibling in the same revision', () => {
    const added = edit({
      devices: [
        { op: 'add', kind: 'input', xml: '<input type="mouse" bus="usb"/>' },
        { op: 'add', kind: 'input', xml: '<input type="tablet" bus="usb"/>' },
        {
          op: 'add',
          kind: 'hostdev',
          xml: '<hostdev type="usb"><source><vendor id="0x1234"/></source></hostdev>',
        },
      ],
    });
    expect(added.errors).toEqual([]);
    const changed = editDefinitionXml(added.xml!, {
      devices: [
        { op: 'remove', id: 'input:0' },
        {
          op: 'update',
          id: 'input:1',
          xml: '<input type="keyboard" bus="usb"/>',
        },
      ],
    });
    expect(changed.errors).toEqual([]);
    expect(
      readDefinitionXml(changed.xml!)
        .devices.slice(3)
        .map((d) => d.id),
    ).toEqual(['input:0', 'hostdev:0']);
    expect(changed.xml).toContain('type="keyboard"');
    expect(changed.xml).toContain('passwd="secret"');
  });
  it('rejects invalid fragments and field-only requests atomically', () => {
    const result = edit({
      devices: [
        { op: 'add', kind: 'tpm', xml: '<tpm/>' },
        { op: 'add', kind: 'rng', xml: '<disk/>' },
        { op: 'add', kind: 'hostdev', fields: {} },
      ],
    });
    expect(result.xml).toBeNull();
    expect(result.errors.map((e) => e.code)).toEqual([
      'kind_changed',
      'required',
    ]);
  });
  it('keeps network disk cookies private and preserves them on other edits', () => {
    const source = domain.replace(
      "<source file='/var/lib/libvirt/images/web.qcow2'/>",
      '<source><cookies><cookie name="session">private</cookie></cookies></source>',
    );
    expect(JSON.stringify(readDefinitionXml(source))).not.toContain('private');
    expect(
      editDefinitionXml(source, {
        devices: [{ op: 'add', kind: 'rng', xml: '<rng/>' }],
      }).xml,
    ).toContain('private');
    expect(
      editDefinitionXml(source, {
        devices: [
          {
            op: 'update',
            id: 'disk:vda',
            xml: '<disk><target dev="vda"/></disk>',
          },
        ],
      }).xml,
    ).toBeNull();
  });
});

it.each([
  ['1', true],
  ['262144', true],
  ['0', false],
  ['262145', false],
])('takes the CPU weight %s: %s', (shares, taken) => {
  const { xml } = editDefinitionXml(domain, {
    devices: [],
    tuning: { shares },
  });
  expect(xml?.includes(`<shares>${shares}</shares>`) ?? false).toBe(taken);
});

it('applies topology, boot priority and tuning together without replacing other XML', () => {
  const source = domain.replace(
    '<devices>',
    '<os><type>hvm</type><boot dev="hd"/></os><devices>',
  );
  const result = editDefinitionXml(source, {
    devices: [],
    tuning: {
      threads: '2',
      cpuset: '0-3',
      shares: '512',
      boot: 'network',
      menu: 'yes',
      pages: 'huge',
      model: 'host-model',
    },
  });
  expect(result.errors).toEqual([]);
  expect(result.xml).toContain('cores="1"');
  expect(readDefinitionXml(result.xml!).tuning).toMatchObject({
    boot: 'network',
    cpuset: '0-3',
    threads: '2',
    pages: 'huge',
  });
  expect(result.xml).toContain('passwd="secret"');
  expect(
    editDefinitionXml(source, { devices: [], tuning: { threads: '3' } }).xml,
  ).toBeNull();
});

it('keeps existing CPU topology consistent when only vCPU count changes', () => {
  const source = domain.replace(
    '<devices>',
    '<cpu><topology sockets="1" cores="1" threads="2"/></cpu><devices>',
  );
  const resize = (vcpus: number) =>
    editDefinitionXml(source, {
      devices: [],
      resources: { vcpus, memoryMiB: 4096 },
    });
  expect(resize(8).xml).toContain('cores="4"');
  expect(resize(3).xml).toBeNull();
});

it('reorders individual devices and replaces global boot order', () => {
  const source = domain.replace(
    '<devices>',
    '<os><type>hvm</type><boot dev="hd"/><boot dev="network"/></os><devices>',
  );
  expect(readDefinitionXml(source).tuning?.bootOrder).toBe(
    'disk:vda,interface:52:54:00:aa:bb:cc',
  );
  const result = editDefinitionXml(source, {
    devices: [],
    tuning: { bootOrder: 'interface:52:54:00:aa:bb:cc,disk:vda' },
  });
  expect(result.errors).toEqual([]);
  expect(result.xml).not.toContain('boot dev=');
  expect(readDefinitionXml(result.xml!).tuning?.bootOrder).toBe(
    'interface:52:54:00:aa:bb:cc,disk:vda',
  );
  expect(
    editDefinitionXml(source, {
      devices: [],
      tuning: { bootOrder: 'graphics:0' },
    }).xml,
  ).toBeNull();
});
it('allows a graphics address to be omitted for automatic host listen settings', () => {
  const result = edit({
    devices: [
      {
        op: 'update',
        id: 'graphics:0',
        fields: { type: 'spice', address: null, port: null },
      },
    ],
  });
  expect(result.errors).toEqual([]);
  expect(readDefinitionXml(result.xml!).devices[2].fields).toMatchObject({
    type: 'spice',
    address: null,
    port: null,
  });
  expect(result.xml).not.toContain('address="null"');
});
