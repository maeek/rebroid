import { describe, it, expect } from 'vitest';
import type { Element, Node } from '@xmldom/xmldom';
import { readConsoleFixture, readFixture } from '../testing/read-fixture';
import { childElements, parseXml } from '../xml/xml-document';
import { editConsoleXml, takeClipboardXml } from './console-setup-xml';
import { readConsoleXml } from './console-xml';

const NEW_HOST = { libvirtVersion: '12.10.0', qemuVersion: '9.2.0' };
const OLD_LIBVIRT = { libvirtVersion: '8.0.0', qemuVersion: '9.2.0' };
const OLD_QEMU = { libvirtVersion: '12.10.0', qemuVersion: '6.0.0' };

const TEXT_NODE = 3;

const isOwned = (element: Element): boolean => {
  const type = element.getAttribute('type');
  return (
    (element.nodeName === 'graphics' && type === 'vnc') ||
    (element.nodeName === 'input' && type === 'tablet') ||
    (element.nodeName === 'channel' && type === 'qemu-vdagent')
  );
};

const strip = (node: Node): void => {
  for (const child of Array.from(node.childNodes)) {
    const blank =
      child.nodeType === TEXT_NODE && (child.nodeValue ?? '').trim() === '';
    if (blank || (child.nodeType === 1 && isOwned(child as Element))) {
      node.removeChild(child);
    } else {
      strip(child);
    }
  }
};

/** The document without the elements the setup owns and without indentation. */
const withoutOwned = (xml: string): string => {
  const document = parseXml(xml, 'domain');
  strip(document.root);
  return document.serialize();
};

const devicesOf = (xml: string) =>
  childElements(parseXml(xml, 'domain').root, 'devices')[0];

const vncGraphics = (xml: string) =>
  childElements(devicesOf(xml), 'graphics').filter(
    (graphics) => graphics.getAttribute('type') === 'vnc',
  );

const vdagentChannels = (xml: string) =>
  childElements(devicesOf(xml), 'channel').filter(
    (channel) => channel.getAttribute('type') === 'qemu-vdagent',
  );

describe('editConsoleXml', () => {
  describe('on the foundation fixtures, only the owned elements change', () => {
    it.each([
      ['a virt-manager UEFI machine with SPICE', 'virt-manager-linux-uefi.xml'],
      ['a virsh BIOS machine with TCP VNC', 'virsh-bios.xml'],
      [
        'a Windows 11 machine with a network VNC',
        'windows-11-tpm-secure-boot.xml',
      ],
      ['a running transient machine', 'transient.xml'],
    ])('%s', (_label, fixture) => {
      const before = readFixture(`machines/${fixture}`);
      const { xml, changed } = editConsoleXml(before, NEW_HOST);
      expect(changed).toBe(true);
      expect(withoutOwned(xml)).toBe(withoutOwned(before));
      expect(readConsoleXml(xml)).toMatchObject({
        vnc: { listen: 'socket', shared: true },
        tablet: true,
      });
    });
  });

  it('adds VNC after the SPICE graphics, without a tablet or a clipboard channel the machine has', () => {
    const before = readFixture('machines/virt-manager-linux-uefi.xml');
    const { xml } = editConsoleXml(before, NEW_HOST);
    const kinds = childElements(devicesOf(xml), 'graphics').map((graphics) =>
      graphics.getAttribute('type'),
    );
    expect(kinds).toEqual(['spice', 'vnc']);
    expect(vncGraphics(xml)[0].toString()).toBe(
      '<graphics type="vnc" sharePolicy="force-shared"><listen type="socket"/></graphics>',
    );
    // The machine's SPICE agent channel and tablet are left alone.
    expect(vdagentChannels(xml)).toHaveLength(0);
    expect(childElements(devicesOf(xml), 'input')).toHaveLength(1);
    // The SPICE graphics are byte for byte as they were.
    const spice = (text: string) =>
      childElements(devicesOf(text), 'graphics')[0].toString();
    expect(spice(xml)).toBe(spice(before));
  });

  it('replaces a TCP listen, keeps the password and unknown attributes, and shares', () => {
    const before = readFixture('machines/windows-11-tpm-secure-boot.xml');
    const { xml } = editConsoleXml(before, NEW_HOST);
    const [vnc] = vncGraphics(xml);
    expect(vnc.toString().replace(/>\s+</g, '><')).toBe(
      '<graphics type="vnc" passwdValidTo="2030-01-01T00:00:00" sharePolicy="force-shared"><listen type="socket"/></graphics>',
    );
  });

  it('only changes the first VNC graphics of a machine that has two', () => {
    const before = readFixture('machines/virsh-bios.xml');
    const { xml } = editConsoleXml(before, NEW_HOST);
    const [first, second] = vncGraphics(xml);
    expect(first.getAttribute('listen')).toBeNull();
    expect(childElements(first, 'listen')).toHaveLength(1);
    const secondBefore = vncGraphics(before)[1];
    expect(second.toString()).toBe(secondBefore.toString());
  });

  it('keeps a password set outside Rebroid', () => {
    const before = readConsoleFixture('vnc-tcp.xml').replace(
      "listen='127.0.0.1'>",
      "listen='127.0.0.1' passwd='s3cret'>",
    );
    const { xml } = editConsoleXml(before, NEW_HOST);
    expect(readConsoleXml(xml).vnc).toMatchObject({
      listen: 'socket',
      password: 's3cret',
    });
  });

  it('shares a socket listen and keeps its path', () => {
    const before = readConsoleFixture('vnc-not-shared.xml');
    const { xml, changed } = editConsoleXml(before, NEW_HOST);
    expect(changed).toBe(true);
    expect(readConsoleXml(xml).vnc).toMatchObject({
      listen: 'socket',
      shared: true,
      socketPath: '/var/lib/libvirt/qemu/domain-3-console-test/vnc.sock',
    });
  });

  it('removes the port attributes beside a socket listen and keeps its path', () => {
    const path = '/var/lib/libvirt/qemu/domain-3-console-test/vnc.sock';
    const before = readConsoleFixture('vnc-not-shared.xml').replace(
      "<graphics type='vnc' ",
      "<graphics type='vnc' port='-1' autoport='yes' websocket='-1' listen='0.0.0.0' sharePolicy='force-shared' ",
    );
    const { xml, changed } = editConsoleXml(before, NEW_HOST);
    expect(changed).toBe(true);
    const graphics = xml.match(/<graphics[^>]*>/)?.[0] ?? '';
    for (const name of ['port', 'autoport', 'websocket', 'listen']) {
      expect(graphics).not.toMatch(new RegExp(`\\s${name}=`));
    }
    expect(readConsoleXml(xml).vnc).toMatchObject({
      listen: 'socket',
      shared: true,
      socketPath: path,
    });
    expect(editConsoleXml(xml, NEW_HOST).changed).toBe(false);
  });

  it('adds VNC to a machine without graphics', () => {
    const before = readConsoleFixture('no-vnc.xml');
    const { xml, changed } = editConsoleXml(before, NEW_HOST);
    expect(changed).toBe(true);
    expect(readConsoleXml(xml).vnc).toMatchObject({
      listen: 'socket',
      shared: true,
    });
  });

  describe('the clipboard channel', () => {
    it('is added with the qemu-vdagent source and the agent port name', () => {
      const { xml } = editConsoleXml(
        readConsoleFixture('no-vnc.xml'),
        NEW_HOST,
      );
      const [channel] = vdagentChannels(xml);
      expect(channel.toString()).toBe(
        '<channel type="qemu-vdagent"><source><clipboard copypaste="yes"/><mouse mode="client"/></source><target type="virtio" name="com.redhat.spice.0"/></channel>',
      );
    });

    it.each([
      ['libvirt older than 8.4', OLD_LIBVIRT],
      ['QEMU older than 6.1', OLD_QEMU],
    ])('is not added with %s', (_label, host) => {
      const { xml } = editConsoleXml(readConsoleFixture('no-vnc.xml'), host);
      expect(vdagentChannels(xml)).toHaveLength(0);
    });

    it('is not added next to a spicevmc channel', () => {
      const before = readConsoleFixture('spicevmc.xml');
      expect(
        vdagentChannels(editConsoleXml(before, NEW_HOST).xml),
      ).toHaveLength(0);
    });

    it('is not added next to a channel on the agent port name', () => {
      const before = readConsoleFixture('no-vnc.xml').replace(
        '</devices>',
        "<channel type='unix'><target type='virtio' name='com.redhat.spice.0'/></channel></devices>",
      );
      expect(
        vdagentChannels(editConsoleXml(before, NEW_HOST).xml),
      ).toHaveLength(0);
    });

    it('gets copypaste on an existing channel without it, keeping its other settings', () => {
      const before = readConsoleFixture('vdagent-disconnected.xml').replace(
        "<clipboard copypaste='yes'/>",
        '',
      );
      const { xml, changed } = editConsoleXml(before, NEW_HOST);
      expect(changed).toBe(true);
      const [channel] = vdagentChannels(xml);
      expect(channel.toString()).toContain('<clipboard copypaste="yes"/>');
      expect(readConsoleXml(xml).vdagent).toMatchObject({ copypaste: true });
    });

    it('gets copypaste on a channel without a source', () => {
      const before = readConsoleFixture('no-vnc.xml').replace(
        '</devices>',
        "<channel type='qemu-vdagent'><target type='virtio' name='com.redhat.spice.0'/></channel></devices>",
      );
      const { xml } = editConsoleXml(before, NEW_HOST);
      expect(vdagentChannels(xml)).toHaveLength(1);
      expect(readConsoleXml(xml).vdagent).toMatchObject({ copypaste: true });
    });

    it('is not added twice', () => {
      const before = readConsoleFixture('vdagent-disconnected.xml');
      const { xml } = editConsoleXml(before, NEW_HOST);
      expect(vdagentChannels(xml)).toHaveLength(1);
    });
  });

  describe('a tablet', () => {
    it('is added to a machine without a pointer device of that kind', () => {
      const { xml } = editConsoleXml(
        readConsoleFixture('no-vnc.xml'),
        NEW_HOST,
      );
      expect(readConsoleXml(xml).tablet).toBe(true);
    });

    it('is not added to a machine that has one on any bus', () => {
      const before = readConsoleFixture('no-vnc.xml').replace(
        '</devices>',
        "<input type='tablet' bus='virtio'/></devices>",
      );
      const { xml } = editConsoleXml(before, NEW_HOST);
      expect(
        childElements(devicesOf(xml), 'input').filter(
          (input) => input.getAttribute('type') === 'tablet',
        ),
      ).toHaveLength(1);
    });
  });

  describe('idempotence', () => {
    it.each([
      'virt-manager-linux-uefi.xml',
      'virsh-bios.xml',
      'windows-11-tpm-secure-boot.xml',
      'transient.xml',
    ])('does nothing a second time on %s', (fixture) => {
      const first = editConsoleXml(
        readFixture(`machines/${fixture}`),
        NEW_HOST,
      );
      const second = editConsoleXml(first.xml, NEW_HOST);
      expect(second).toEqual({ xml: first.xml, changed: false });
    });

    it('returns the text itself for a machine that is set up', () => {
      const before = readConsoleFixture('vnc-socket-inactive.xml');
      const withVdagent = before.replace(
        '</devices>',
        "<channel type='qemu-vdagent'><source><clipboard copypaste='yes'/></source><target type='virtio' name='com.redhat.spice.0'/></channel></devices>",
      );
      expect(editConsoleXml(withVdagent, NEW_HOST)).toEqual({
        xml: withVdagent,
        changed: false,
      });
    });

    it('does not change a running machine whose live XML carries the generated path', () => {
      const live = readConsoleFixture('vnc-socket-live.xml');
      expect(editConsoleXml(live, NEW_HOST).changed).toBe(false);
    });
  });

  it('refuses text that is not a domain', () => {
    expect(() => editConsoleXml('<network/>', NEW_HOST)).toThrow();
  });
});

describe('takeClipboardXml', () => {
  const channels = (xml: string) =>
    childElements(devicesOf(xml), 'channel').map((channel) =>
      channel.toString().replace(/>\s+</g, '><'),
    );

  it('makes the channel of SPICE one of the console, at the same port and address', () => {
    const before = readFixture('machines/virt-manager-linux-uefi.xml');
    const { xml, changed } = takeClipboardXml(before);
    expect(changed).toBe(true);
    expect(readConsoleXml(xml)).toMatchObject({
      spiceAgentChannel: false,
      vdagent: { copypaste: true },
    });
    expect(channels(xml)).toContainEqual(
      expect.stringMatching(
        /^<channel type="qemu-vdagent"><target type="virtio" name="com.redhat.spice.0"\/>(<address [^>]*>)?<source><clipboard copypaste="yes"\/><mouse mode="client"\/><\/source><\/channel>$/,
      ),
    );
    // The other channels and the SPICE screen stay.
    expect(channels(xml)).toHaveLength(channels(before).length);
    expect(xml).toContain('<graphics type="spice"');
    expect(takeClipboardXml(xml)).toEqual({ xml, changed: false });
  });

  it('leaves one channel on the port when the machine has two', () => {
    const { xml } = takeClipboardXml(
      `<domain><devices><channel type='spicevmc'><target type='virtio' name='com.redhat.spice.0'/></channel><channel type='qemu-vdagent'><source><clipboard copypaste='yes'/></source><target type='virtio' name='com.redhat.spice.0'/></channel></devices></domain>`,
    );
    expect(channels(xml)).toEqual([
      '<channel type="qemu-vdagent"><source><clipboard copypaste="yes"/></source><target type="virtio" name="com.redhat.spice.0"/></channel>',
    ]);
  });

  it('changes nothing without such a channel', () => {
    const xml = readFixture('machines/virsh-bios.xml');
    expect(takeClipboardXml(xml)).toEqual({ xml, changed: false });
  });
});
