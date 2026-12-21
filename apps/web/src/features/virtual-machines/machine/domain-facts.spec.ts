import { describe, expect, it } from 'vitest'
import { domainFacts } from './domain-facts'

const xml = `<domain type='kvm' id='25'>
  <name>ubuntu</name>
  <metadata>
    <libosinfo:libosinfo xmlns:libosinfo="http://libosinfo.org/xmlns/libvirt/domain/1.0">
      <libosinfo:os id="http://ubuntu.com/ubuntu/25.10"/>
    </libosinfo:libosinfo>
  </metadata>
  <memory unit='KiB'>16777216</memory>
  <currentMemory unit='GiB'>16</currentMemory>
  <resource><partition>/machine</partition></resource>
  <os firmware='efi'>
    <type arch='x86_64' machine='pc-q35-6.2'>hvm</type>
    <loader readonly='yes' type='pflash'>/usr/share/OVMF/OVMF_CODE_4M.fd</loader>
    <nvram>/var/lib/libvirt/qemu/nvram/ubuntu_VARS.fd</nvram>
  </os>
  <features><acpi/><apic/><vmport state='off'/></features>
  <cpu mode='host-passthrough' check='none'/>
  <clock offset='utc'/>
  <devices>
    <emulator>/usr/bin/qemu-system-x86_64</emulator>
    <disk type='file' device='disk'>
      <target dev='vda' bus='virtio'/>
      <address type='pci' domain='0x0000' bus='0x04' slot='0x00' function='0x0'/>
    </disk>
    <interface type='network'>
      <mac address='52:54:00:03:36:E1'/>
      <address type='pci' domain='0x0000' bus='0x01' slot='0x00' function='0x0'/>
    </interface>
    <controller type='usb' index='0' model='qemu-xhci'/>
    <serial type='pty'><target type='isa-serial' port='0'/></serial>
    <channel type='unix'>
      <target type='virtio' name='org.qemu.guest_agent.0'/>
      <address type='virtio-serial' controller='0' bus='0' port='1'/>
    </channel>
    <input type='tablet' bus='usb'><address type='usb' bus='0' port='1'/></input>
    <video><model type='virtio' heads='1'/></video>
    <rng model='virtio'><backend model='random'>/dev/urandom</backend></rng>
  </devices>
</domain>`

describe('domainFacts', () => {
  it('reads the platform', () => {
    expect(domainFacts(xml)?.platform).toEqual({
      id: '25',
      hypervisor: 'kvm',
      arch: 'x86_64',
      machineType: 'pc-q35-6.2',
      emulator: '/usr/bin/qemu-system-x86_64',
      firmware: 'uefi',
      loader: '/usr/share/OVMF/OVMF_CODE_4M.fd',
      nvram: '/var/lib/libvirt/qemu/nvram/ubuntu_VARS.fd',
      cpuMode: 'host-passthrough',
      features: ['acpi', 'apic', 'vmport'],
      clock: 'utc',
      partition: '/machine',
      memoryKiB: 16777216,
      currentMemoryKiB: 16777216,
      guestOs: 'http://ubuntu.com/ubuntu/25.10'
    })
  })

  it('lists the devices the editor does not edit, with their addresses', () => {
    const facts = domainFacts(xml)
    expect(facts?.devices.map(device => [device.category, device.name, device.type, device.address])).toEqual([
      ['controllers', 'USB 0', 'qemu-xhci', null],
      ['serial', 'serial0', 'serial · isa-serial', null],
      ['serial', 'org.qemu.guest_agent.0', 'channel · virtio', 'VirtIO-serial 0:0:1'],
      ['input', 'Tablet', 'usb', 'USB 0-1'],
      ['display', 'video0', 'virtio', null],
      ['system', 'RNG', 'virtio', null]
    ])
    expect(facts?.addresses).toEqual({
      disks: { vda: 'PCI 0000:04:00.0' },
      interfaces: { '52:54:00:03:36:e1': 'PCI 0000:01:00.0' }
    })
  })

  it('returns null for XML that is not a domain', () => {
    expect(domainFacts('<network/>')).toBeNull()
    expect(domainFacts('<domain>')).toBeNull()
  })
})
