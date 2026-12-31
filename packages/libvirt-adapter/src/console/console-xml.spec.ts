import { describe, it, expect } from 'vitest';
import { readConsoleFixture } from '../testing/read-fixture';
import { XmlParseError } from '../xml/xml-document';
import { readConsoleXml } from './console-xml';

const SOCKET = '/var/lib/libvirt/qemu/domain-3-console-test/vnc.sock';

describe('readConsoleXml', () => {
  it('reads whether there is a sound card', () => {
    const withDevices = (devices: string) =>
      readConsoleXml(`<domain><devices>${devices}</devices></domain>`).sound;
    expect(withDevices("<sound model='ich9'/>")).toBe(true);
    expect(withDevices("<audio id='1' type='none'/>")).toBe(false);
  });

  it('reads a VNC socket listen, force-shared, a tablet and a connected vdagent', () => {
    expect(readConsoleXml(readConsoleFixture('vnc-socket-live.xml'))).toEqual({
      vnc: {
        listen: 'socket',
        socketPath: SOCKET,
        shared: true,
        password: null,
      },
      tablet: true,
      sound: false,
      vdagent: { connected: true, copypaste: true },
      spiceAgentChannel: false,
    });
  });

  it('reads the inactive definition, whose socket has no path yet', () => {
    expect(
      readConsoleXml(readConsoleFixture('vnc-socket-inactive.xml')),
    ).toMatchObject({
      vnc: { listen: 'socket', socketPath: null, shared: true },
      tablet: true,
      vdagent: null,
    });
  });

  it('reads a socket given only as the graphics attribute', () => {
    expect(
      readConsoleXml(readConsoleFixture('vnc-socket-legacy-attribute.xml')).vnc,
    ).toMatchObject({ listen: 'socket', socketPath: SOCKET });
  });

  it('reads VNC on TCP as a listen that is not a socket', () => {
    expect(readConsoleXml(readConsoleFixture('vnc-tcp.xml')).vnc).toEqual({
      listen: 'other',
      socketPath: null,
      shared: false,
      password: null,
    });
  });

  it('reads a socket without force-shared as not shared', () => {
    expect(
      readConsoleXml(readConsoleFixture('vnc-not-shared.xml')).vnc,
    ).toMatchObject({ listen: 'socket', shared: false });
  });

  it('reads a password, which only the secure XML carries', () => {
    expect(
      readConsoleXml(readConsoleFixture('vnc-password.xml')).vnc?.password,
    ).toBe('s3cret');
  });

  it('reads a vdagent channel that no guest process has open as disconnected', () => {
    expect(
      readConsoleXml(readConsoleFixture('vdagent-disconnected.xml')),
    ).toMatchObject({ vdagent: { connected: false } });
  });

  it('reads a vdagent channel without copypaste as clipboard sharing off', () => {
    const xml = readConsoleFixture('vdagent-disconnected.xml').replace(
      "<clipboard copypaste='yes'/>",
      '',
    );
    expect(readConsoleXml(xml)).toMatchObject({
      vdagent: { copypaste: false },
    });
  });

  it('reads a spicevmc channel as owning the guest agent', () => {
    expect(readConsoleXml(readConsoleFixture('spicevmc.xml'))).toMatchObject({
      vnc: null,
      vdagent: null,
      spiceAgentChannel: true,
    });
  });

  it('finds no VNC and no tablet on a SPICE-only machine', () => {
    expect(readConsoleXml(readConsoleFixture('no-vnc.xml'))).toEqual({
      vnc: null,
      tablet: false,
      sound: false,
      vdagent: null,
      spiceAgentChannel: false,
    });
  });

  it('treats a channel without a target name as using the agent port name', () => {
    const xml = `<domain><devices><channel type='unix'><target type='virtio'/></channel></devices></domain>`;
    expect(readConsoleXml(xml).spiceAgentChannel).toBe(true);
  });

  it('does not treat the guest agent channel as a spice agent', () => {
    const xml = `<domain><devices><channel type='unix'><target type='virtio' name='org.qemu.guest_agent.0'/></channel></devices></domain>`;
    expect(readConsoleXml(xml).spiceAgentChannel).toBe(false);
  });

  it('lets the first listen decide', () => {
    const xml = `<domain><devices><graphics type='vnc'><listen type='address' address='0.0.0.0'/><listen type='socket' socket='/x/vnc.sock'/></graphics></devices></domain>`;
    expect(readConsoleXml(xml).vnc).toMatchObject({ listen: 'other' });
  });

  it('reads a machine without devices as having nothing', () => {
    expect(readConsoleXml('<domain/>')).toEqual({
      vnc: null,
      tablet: false,
      sound: false,
      vdagent: null,
      spiceAgentChannel: false,
    });
  });

  it('refuses text that is not a domain', () => {
    expect(() => readConsoleXml('<network/>')).toThrow(XmlParseError);
    expect(() => readConsoleXml('<domain>')).toThrow(XmlParseError);
  });
});
