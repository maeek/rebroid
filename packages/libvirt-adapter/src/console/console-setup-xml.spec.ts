import { describe, it, expect } from 'vitest';
import { readConsoleFixture, readFixture } from '../testing/read-fixture';
import { childElements, parseXml } from '../xml/xml-document';
import { editConsoleXml, takeClipboardXml } from './console-setup-xml';
import { readConsoleXml } from './console-xml';

const NEW_HOST = { libvirtVersion: '12.10.0', qemuVersion: '9.2.0' };

const devicesOf = (xml: string) =>
  childElements(parseXml(xml, 'domain').root, 'devices')[0];

const vdagentChannels = (xml: string) =>
  childElements(devicesOf(xml), 'channel').filter(
    (channel) => channel.getAttribute('type') === 'qemu-vdagent',
  );

describe('editConsoleXml', () => {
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

  describe('the clipboard channel', () => {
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
  });

  describe('idempotence', () => {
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
});
