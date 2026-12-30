import {
  parseLightXml,
  lightAttribute as attribute,
  lightChildren as childElements,
  lightFirst as firstChild,
  type LightElement as Element,
} from '../xml/light-xml';

/** The port name the SPICE and `qemu-vdagent` channels use unless the XML names another. */
export const AGENT_PORT_NAME = 'com.redhat.spice.0';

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
  /** It has a sound card. */
  sound: boolean;
  /**
   * The `qemu-vdagent` channel, whether a guest process has it open and
   * whether it shares the clipboard (`<clipboard copypaste='yes'/>`; libvirt
   * leaves sharing off without it); null without the channel.
   */
  vdagent: { connected: boolean; copypaste: boolean } | null;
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

/** Whether a channel that is not `qemu-vdagent` has the guest agent. */
export const ownsGuestAgent = (type: string | null, port: string | null) =>
  type !== 'qemu-vdagent' && (type === 'spicevmc' || port === AGENT_PORT_NAME);

const targetName = (channel: Element): string | null => {
  const target = firstChild(channel, 'target');
  if (!target || attribute(target, 'type') !== 'virtio') return null;
  return attribute(target, 'name') ?? AGENT_PORT_NAME;
};

/**
 * Reads the console facts from a domain's XML. Throws `XmlParseError` for
 * text that is not a domain document.
 */
export const readConsoleXml = (xml: string): ConsoleXmlFacts =>
  readConsoleFacts(parseLightXml(xml, 'domain'));

/** Reads the console facts from an already parsed `<domain>` element. */
const readConsoleFacts = (root: Element): ConsoleXmlFacts => {
  const devices = firstChild(root, 'devices');
  if (!devices) {
    return {
      vnc: null,
      tablet: false,
      sound: false,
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
  const vdagentSource = vdagentChannel
    ? firstChild(vdagentChannel, 'source')
    : null;
  const vdagentClipboard = vdagentSource
    ? firstChild(vdagentSource, 'clipboard')
    : null;
  return {
    vnc: vncGraphics ? readVnc(vncGraphics) : null,
    tablet: childElements(devices, 'input').some(
      (input) => attribute(input, 'type') === 'tablet',
    ),
    sound: firstChild(devices, 'sound') !== null,
    vdagent: vdagentChannel
      ? {
          connected:
            vdagentTarget !== null &&
            attribute(vdagentTarget, 'state') === 'connected',
          copypaste:
            vdagentClipboard !== null &&
            attribute(vdagentClipboard, 'copypaste') === 'yes',
        }
      : null,
    spiceAgentChannel: channels.some((channel) =>
      ownsGuestAgent(attribute(channel, 'type'), targetName(channel)),
    ),
  };
};
