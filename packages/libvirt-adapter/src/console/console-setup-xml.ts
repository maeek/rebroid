import type { Element } from '@xmldom/xmldom';
import {
  attribute,
  childElements,
  firstChild,
  insertElementAfter,
  parseXml,
  removeAttribute,
  removeElement,
  type XmlDocument,
} from '../xml/xml-document';
import { vdagentSupported } from './console-info';
import {
  AGENT_PORT_NAME,
  ownsGuestAgent,
  readConsoleXml,
  type ConsoleXmlFacts,
} from './console-xml';

/** What the host contributes to whether the clipboard channel can be added. */
export interface ConsoleSetupHost {
  libvirtVersion: string;
  qemuVersion: string;
}

export interface ConsoleSetupEdit {
  /** The edited XML; the input text itself when nothing changed. */
  xml: string;
  changed: boolean;
}

/** The attributes that name where VNC listens; the one `<listen type='socket'/>` replaces them. */
const LISTEN_ATTRIBUTES = [
  'listen',
  'port',
  'autoport',
  'websocket',
  'socket',
] as const;

/** What may not stay beside a socket listen: the address and port attributes (the `socket` attribute names the path and stays). */
const STRAY_LISTEN_ATTRIBUTES = ['listen', 'port', 'autoport', 'websocket'];

const isVnc = (graphics: Element): boolean =>
  attribute(graphics, 'type') === 'vnc';

const lastOf = (elements: Element[]): Element | null => elements.at(-1) ?? null;

const socketListen = (document: XmlDocument): Element =>
  document.createElement('listen', { type: 'socket' });

/**
 * Makes the first VNC graphics listen on a Unix socket libvirt names, and
 * shares it. A listen that already is a socket keeps its path; the `port`, `autoport`, `websocket` and `listen` attributes are removed beside it.
 */
const setUpVnc = (
  document: XmlDocument,
  devices: Element,
  facts: ConsoleXmlFacts,
): boolean => {
  const graphicsList = childElements(devices, 'graphics');
  const graphics = graphicsList.find(isVnc);
  if (!graphics) {
    const added = document.createElement('graphics', {
      type: 'vnc',
      sharePolicy: 'force-shared',
    });
    added.appendChild(socketListen(document));
    insertElementAfter(devices, added, lastOf(graphicsList));
    return true;
  }
  let changed = false;
  if (facts.vnc?.listen !== 'socket') {
    const listens = childElements(graphics, 'listen');
    insertElementAfter(graphics, socketListen(document), listens[0] ?? null);
    listens.forEach(removeElement);
    LISTEN_ATTRIBUTES.forEach((name) => removeAttribute(graphics, name));
    changed = true;
  } else {
    // The socket listen and its path stay; the attributes of another listen go.
    for (const name of STRAY_LISTEN_ATTRIBUTES) {
      if (attribute(graphics, name) === null) continue;
      removeAttribute(graphics, name);
      changed = true;
    }
  }
  if (attribute(graphics, 'sharePolicy') !== 'force-shared') {
    graphics.setAttribute('sharePolicy', 'force-shared');
    changed = true;
  }
  return changed;
};

const setUpTablet = (document: XmlDocument, devices: Element): void => {
  const tablet = document.createElement('input', {
    type: 'tablet',
    bus: 'usb',
  });
  insertElementAfter(devices, tablet, lastOf(childElements(devices, 'input')));
};

const vdagentSource = (document: XmlDocument): Element => {
  const source = document.createElement('source');
  source.appendChild(document.createElement('clipboard', { copypaste: 'yes' }));
  source.appendChild(document.createElement('mouse', { mode: 'client' }));
  return source;
};

const setUpVdagent = (document: XmlDocument, devices: Element): void => {
  const channel = document.createElement('channel', { type: 'qemu-vdagent' });
  channel.appendChild(vdagentSource(document));
  channel.appendChild(
    document.createElement('target', {
      type: 'virtio',
      name: AGENT_PORT_NAME,
    }),
  );
  insertElementAfter(
    devices,
    channel,
    lastOf(childElements(devices, 'channel')),
  );
};

/** Turns clipboard sharing on in an existing `qemu-vdagent` channel, keeping its other settings. */
const enableCopypaste = (document: XmlDocument, devices: Element): void => {
  const channel = childElements(devices, 'channel').find(
    (candidate) => attribute(candidate, 'type') === 'qemu-vdagent',
  );
  if (!channel) return;
  let source = firstChild(channel, 'source');
  if (!source) {
    source = document.createElement('source');
    insertElementAfter(channel, source, null);
  }
  const clipboard = firstChild(source, 'clipboard');
  if (clipboard) {
    clipboard.setAttribute('copypaste', 'yes');
    return;
  }
  insertElementAfter(
    source,
    document.createElement('clipboard', { copypaste: 'yes' }),
    null,
  );
};

/**
 * Edits a domain's definition so its console works, and nothing else:
 * the first VNC graphics listens on a libvirt-named Unix socket with
 * `force-shared` (or is added), a USB tablet is added unless any tablet exists,
 * and a `qemu-vdagent` clipboard channel is added when the host supports it
 * and the machine has no agent channel, or gets clipboard sharing turned on
 * when it has one without. `passwd` and every other attribute,
 * child and unknown element stay. SPICE graphics are never touched.
 * Throws `XmlParseError` for text that is not a domain document.
 */
export const editConsoleXml = (
  xml: string,
  host: ConsoleSetupHost,
): ConsoleSetupEdit => {
  const facts = readConsoleXml(xml);
  const document = parseXml(xml, 'domain');
  const { root } = document;
  let devices = firstChild(root, 'devices');
  if (!devices) {
    devices = document.createElement('devices');
    insertElementAfter(root, devices, null);
  }
  const vncChanged = setUpVnc(document, devices, facts);
  const addTablet = !facts.tablet;
  if (addTablet) setUpTablet(document, devices);
  const addVdagent =
    !facts.vdagent &&
    !facts.spiceAgentChannel &&
    vdagentSupported(host.libvirtVersion, host.qemuVersion);
  if (addVdagent) setUpVdagent(document, devices);
  const enableClipboard = facts.vdagent !== null && !facts.vdagent.copypaste;
  if (enableClipboard) enableCopypaste(document, devices);
  const changed = vncChanged || addTablet || addVdagent || enableClipboard;
  return { xml: changed ? document.serialize() : xml, changed };
};

const channelPort = (channel: Element): string | null => {
  const target = firstChild(channel, 'target');
  if (!target || attribute(target, 'type') !== 'virtio') return null;
  return attribute(target, 'name') ?? AGENT_PORT_NAME;
};

/**
 * Makes the guest agent channel that SPICE owns a `qemu-vdagent` one, at the
 * same port and address, so the guest finds its agent where it was. Its other
 * children belong to the old kind and go. Nothing else changes; without such
 * a channel the text stays as it is.
 * Throws `XmlParseError` for text that is not a domain document.
 */
export const takeClipboardXml = (xml: string): ConsoleSetupEdit => {
  if (!readConsoleXml(xml).spiceAgentChannel) return { xml, changed: false };
  const document = parseXml(xml, 'domain');
  const devices = firstChild(document.root, 'devices');
  if (!devices) return { xml, changed: false };
  const isVdagent = (channel: Element) =>
    attribute(channel, 'type') === 'qemu-vdagent';
  const channels = childElements(devices, 'channel');
  const owners = channels.filter((channel) =>
    ownsGuestAgent(attribute(channel, 'type'), channelPort(channel)),
  );
  // A port can have one channel only.
  const kept = channels.some(isVdagent) ? undefined : owners[0];
  for (const channel of owners) {
    if (channel !== kept) {
      removeElement(channel);
      continue;
    }
    for (const child of childElements(channel)) {
      if (!['target', 'address'].includes(child.nodeName)) removeElement(child);
    }
    channel.setAttribute('type', 'qemu-vdagent');
    const target = firstChild(channel, 'target');
    target?.removeAttribute('state');
    insertElementAfter(channel, vdagentSource(document), null);
  }
  return { xml: document.serialize(), changed: true };
};
