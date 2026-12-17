import type { Element } from '@xmldom/xmldom';
import {
  attribute,
  childElements,
  firstChild,
  parseXml,
} from '../xml/xml-document';

/** The port name the SPICE and `qemu-vdagent` channels use unless the XML names another. */
const AGENT_PORT_NAME = 'com.redhat.spice.0';

export interface VncFacts {
  /** `socket` when VNC listens on a Unix socket, `other` for an address, a network or nothing. */
  listen: 'socket' | 'other';
  /** The socket path; null when libvirt has not generated one (the machine is shut off). */
  socketPath: string | null;
  /** The share policy is `force-shared`. */
  shared: boolean;
  /** The `passwd` attribute; only present in XML read with libvirt's secure flag. */
  password: string | null;
}

/** What the console needs from a machine's XML. Unknown elements are ignored. */
export interface ConsoleXmlFacts {
  vnc: VncFacts | null;
  tablet: boolean;
  /** The `qemu-vdagent` channel and whether a guest process has it open; null without the channel. */
  vdagent: { connected: boolean } | null;
  /** A `spicevmc` channel, or another channel on the agent's port name, owns the guest agent. */
  spiceAgentChannel: boolean;
}

/**
 * libvirt writes a socket listen as `<listen type='socket' socket='...'/>`
 * and, in the running machine's XML, repeats the path as the graphics'
 * `socket` attribute; either may carry it. A listen element wins over the
 * attribute.
 */
const readVnc = (graphics: Element): VncFacts => {
  const [first] = childElements(graphics, 'listen');
  const legacySocket = attribute(graphics, 'socket');
  // The first listen decides, as libvirt reads them; with none, the legacy attribute does.
  const isSocket = first
    ? attribute(first, 'type') === 'socket'
    : legacySocket !== null;
  const path = (first ? attribute(first, 'socket') : null) ?? legacySocket;
  return {
    listen: isSocket ? 'socket' : 'other',
    socketPath: isSocket && path ? path : null,
    shared: attribute(graphics, 'sharePolicy') === 'force-shared',
    password: attribute(graphics, 'passwd'),
  };
};

const targetName = (channel: Element): string | null => {
  const target = firstChild(channel, 'target');
  if (!target || attribute(target, 'type') !== 'virtio') return null;
  return attribute(target, 'name') ?? AGENT_PORT_NAME;
};

/**
 * Reads the console facts from a domain's XML. Throws `XmlParseError` for
 * text that is not a domain document.
 */
export const readConsoleXml = (xml: string): ConsoleXmlFacts => {
  const root = parseXml(xml, 'domain').root;
  const devices = firstChild(root, 'devices');
  if (!devices) {
    return {
      vnc: null,
      tablet: false,
      vdagent: null,
      spiceAgentChannel: false,
    };
  }
  const vncGraphics = childElements(devices, 'graphics').find(
    (graphics) => attribute(graphics, 'type') === 'vnc',
  );
  const channels = childElements(devices, 'channel');
  const vdagentChannel = channels.find(
    (channel) => attribute(channel, 'type') === 'qemu-vdagent',
  );
  const vdagentTarget = vdagentChannel
    ? firstChild(vdagentChannel, 'target')
    : null;
  return {
    vnc: vncGraphics ? readVnc(vncGraphics) : null,
    tablet: childElements(devices, 'input').some(
      (input) => attribute(input, 'type') === 'tablet',
    ),
    vdagent: vdagentChannel
      ? {
          connected:
            vdagentTarget !== null &&
            attribute(vdagentTarget, 'state') === 'connected',
        }
      : null,
    spiceAgentChannel: channels.some(
      (channel) =>
        attribute(channel, 'type') !== 'qemu-vdagent' &&
        (attribute(channel, 'type') === 'spicevmc' ||
          targetName(channel) === AGENT_PORT_NAME),
    ),
  };
};
