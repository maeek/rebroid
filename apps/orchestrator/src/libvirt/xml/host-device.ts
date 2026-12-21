import type { HostDevice } from '../contracts/libvirt-machine-definition';
import { attribute, firstChild, parseXml, textOf } from './xml-document';

// Project only the guest attachment address. Node XML also contains host topology.
export const hostDevice = (name: string, xml: string): HostDevice | null => {
  const cap = firstChild(parseXml(xml, 'device').root, 'capability');
  if (!cap) return null;
  const value = (key: string) => textOf(firstChild(cap, key)) ?? '';
  const number = (key: string, max: number) => {
    const raw = value(key);
    return /^\d+$/.test(raw) && Number(raw) <= max ? Number(raw) : null;
  };
  const product = textOf(firstChild(cap, 'product'));
  const label = product ? name + ' · ' + product : name;
  switch (attribute(cap, 'type')) {
    case 'pci': {
      const domain = number('domain', 65535),
        bus = number('bus', 255),
        slot = number('slot', 31),
        fn = number('function', 7);
      if (domain === null || bus === null || slot === null || fn === null)
        return null;
      return {
        name: label,
        type: 'pci',
        source: `<source><address domain="0x${domain.toString(16)}" bus="0x${bus.toString(16)}" slot="0x${slot.toString(16)}" function="0x${fn.toString(16)}"/></source>`,
      };
    }
    case 'usb_device': {
      const bus = number('bus', 255),
        device = number('device', 127);
      const vendor = firstChild(cap, 'vendor'),
        part = firstChild(cap, 'product');
      const vid = vendor && attribute(vendor, 'id'),
        pid = part && attribute(part, 'id');
      if (
        !bus ||
        !device ||
        !vid ||
        !pid ||
        !/^0x[0-9a-f]{4}$/i.test(vid) ||
        !/^0x[0-9a-f]{4}$/i.test(pid)
      )
        return null;
      return {
        name: label,
        type: 'usb',
        source: `<source><vendor id="${vid}"/><product id="${pid}"/><address bus="${bus}" device="${device}"/></source>`,
      };
    }
    case 'mdev': {
      const uuid = value('uuid');
      if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(uuid))
        return null;
      return {
        name,
        type: 'mdev',
        source: `<source><address uuid="${uuid}"/></source>`,
      };
    }
    default:
      return null;
  }
};
