import { describe, it, expect } from 'vitest';
import { XmlParseError } from '../xml/xml-document';
import { readTuningXml } from './tuning-xml';

const xml = `<domain type='kvm' id='3'>
  <name>vm</name>
  <memory unit='GiB'>4</memory>
  <currentMemory unit='KiB'>2097152</currentMemory>
  <on_poweroff>destroy</on_poweroff>
  <on_reboot>restart</on_reboot>
  <on_crash>coredump-restart</on_crash>
  <on_lockfailure>pause</on_lockfailure>
  <devices>
    <disk type='file' device='disk'><source file='/images/vm.qcow2'/><target dev='vda' bus='virtio'/></disk>
    <disk type='file' device='cdrom'><target dev='sda' bus='sata'/></disk>
    <disk type='file' device='disk'><source file='/images/x.qcow2'/></disk>
    <interface type='network'><mac address='52:54:00:AA:BB:CC'/><source network='default'/><target dev='vnet3'/></interface>
    <interface type='user'><mac address='52:54:00:00:00:02'/></interface>
    <interface type='user'/>
    <memballoon model='virtio'><stats period='10'/></memballoon>
  </devices>
</domain>`;

describe('readTuningXml', () => {
  it('reads devices, guest event handling, balloon and statistics period', () => {
    expect(readTuningXml(xml)).toEqual({
      interfaces: [
        { mac: '52:54:00:aa:bb:cc', target: 'vnet3' },
        { mac: '52:54:00:00:00:02', target: null },
      ],
      disks: [
        { target: 'vda', device: 'disk' },
        { target: 'sda', device: 'cdrom' },
      ],
      lifecycle: {
        onPoweroff: 'destroy',
        onReboot: 'restart',
        onCrash: 'coredump-restart',
        onLockfailure: 'pause',
      },
      balloon: { currentKib: 2_097_152, maximumKib: 4_194_304 },
      memoryStatsPeriod: 10,
    });
  });

  it('leaves unknown or missing values null', () => {
    const facts = readTuningXml(
      `<domain type='kvm'><name>vm</name><memory>1024</memory><on_crash>explode</on_crash><devices><memballoon model='none'/></devices></domain>`,
    );
    expect(facts.lifecycle).toEqual({
      onPoweroff: null,
      onReboot: null,
      onCrash: null,
      onLockfailure: null,
    });
    expect(facts.balloon).toEqual({ currentKib: 1024, maximumKib: 1024 });
    expect(facts.memoryStatsPeriod).toBeNull();
  });

  it('reports a balloon without statistics as period 0', () => {
    const facts = readTuningXml(
      `<domain><memory>1</memory><devices><memballoon model='virtio'/></devices></domain>`,
    );
    expect(facts.memoryStatsPeriod).toBe(0);
  });

  it('refuses text that is not a domain', () => {
    expect(() => readTuningXml('<network/>')).toThrow(XmlParseError);
  });
});
