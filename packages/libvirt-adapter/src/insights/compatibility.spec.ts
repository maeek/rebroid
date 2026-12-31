import { describe, it, expect } from 'vitest';
import { fakeDomainCapabilities } from '../testing/fake-domain-capabilities';
import { readFixture } from '../testing/read-fixture';
import { compatibilityOf } from './compatibility';

const machine = readFixture('machines/virt-manager-linux-uefi.xml');

describe('compatibilityOf', () => {
  it('describes what the host supports for the machine type', () => {
    const report = compatibilityOf(machine, fakeDomainCapabilities);

    expect(report.target).toEqual({
      emulator: '/usr/bin/qemu-system-x86_64',
      arch: 'x86_64',
      machine: 'pc-q35-9.2',
      virtType: 'kvm',
    });
    expect(report.maxVcpus).toBe(4096);
    expect(report.cpuModes).toContainEqual({
      name: 'host-model',
      supported: true,
      model: 'Skylake-Client-IBRS',
    });
    expect(report.firmware).toEqual(['bios', 'efi']);
    expect(report.secureBoot).toBe(true);
    expect(report.features).toContainEqual({
      name: 'sev',
      status: 'unsupported',
    });
    expect(report.options['video.model.type']).toEqual([
      'vga',
      'qxl',
      'virtio',
    ]);
  });

  it('checks the machine’s own settings and devices', () => {
    const { checks } = compatibilityOf(machine, fakeDomainCapabilities);

    expect(checks).toEqual(
      expect.arrayContaining([
        {
          subject: 'setting:cpu',
          path: 'cpu.mode',
          value: 'host-passthrough',
          status: 'supported',
        },
        {
          subject: 'setting:vcpus',
          path: 'vcpu.max',
          value: '4',
          status: 'supported',
        },
        {
          subject: 'setting:firmware',
          path: 'os.firmware',
          value: 'efi',
          status: 'supported',
        },
        {
          subject: 'setting:firmware',
          path: 'os.loader.secure',
          value: 'yes',
          status: 'supported',
        },
        {
          subject: 'disk:vda',
          path: 'disk.target.bus',
          value: 'virtio',
          status: 'supported',
        },
        {
          subject: 'graphics:0',
          path: 'graphics.type',
          value: 'spice',
          status: 'supported',
        },
        {
          subject: 'video:0',
          path: 'video.model.type',
          value: 'virtio',
          status: 'supported',
        },
      ]),
    );
    // The fake capabilities say nothing about sound cards: unknown, never assumed.
    expect(checks).toContainEqual({
      subject: 'sound:0',
      path: 'sound.model',
      value: 'ich9',
      status: 'unknown',
    });
  });

  it('marks values the host does not offer as unsupported', () => {
    const report = compatibilityOf(
      machine.replace(
        "<model type='virtio' heads='1'",
        "<model type='bochs' heads='1'",
      ),
      fakeDomainCapabilities.replace(
        "<mode name='host-passthrough' supported='yes'/>",
        "<mode name='host-passthrough' supported='no'/>",
      ),
    );

    expect(report.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'cpu.mode', status: 'unsupported' }),
        expect.objectContaining({
          path: 'video.model.type',
          value: 'bochs',
          status: 'unsupported',
        }),
      ]),
    );
  });

  it('reports everything unknown when the host says nothing', () => {
    const report = compatibilityOf(machine, '<domainCapabilities/>');

    expect(report.firmware).toEqual([]);
    expect(report.secureBoot).toBeNull();
    expect(report.maxVcpus).toBeNull();
    expect(new Set(report.checks.map((check) => check.status))).toEqual(
      new Set(['unknown']),
    );
  });
});
