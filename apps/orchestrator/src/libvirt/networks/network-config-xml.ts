import type { Element } from '@xmldom/xmldom';
import {
  directForwardModes,
  editableForwardModes,
  type EditableForwardMode,
  type NetworkBandwidth,
  type NetworkDhcpHost,
  type NetworkDnsHost,
  type NetworkIpSettings,
  type NetworkLiveUpdate,
  type NetworkPortGroup,
  type NetworkRate,
  type NetworkSettings,
} from '../contracts/libvirt-network-config';
import type { DhcpRange } from '../contracts/libvirt-network';
import {
  attribute,
  childElements,
  firstChild,
  insertElementAfter,
  parseXml,
  removeAttribute,
  removeElement,
  serializeElement,
  textOf,
  type XmlDocument,
} from '../xml/xml-document';

/** A network's identity and editable settings, read from its XML. */
export interface NetworkConfigRead {
  name: string;
  uuid: string | null;
  /** Null when the XML uses something the structured editor does not write (it is edited as XML). */
  settings: NetworkSettings | null;
}

const isEditableMode = (value: string): value is EditableForwardMode =>
  (editableForwardModes as readonly string[]).includes(value);

export const isDirectMode = (mode: EditableForwardMode): boolean =>
  (directForwardModes as readonly string[]).includes(mode);

/** Whether a mode puts guests on an existing host bridge or interface, so the network has no addresses. */
export const carriesNoAddresses = (settings: NetworkSettings): boolean =>
  isDirectMode(settings.forward.mode) || settings.forward.mode === 'bridge';

const integerOf = (text: string | null): number | null => {
  if (text === null || !/^\d{1,10}$/.test(text)) return null;
  return Number(text);
};

const prefixOfNetmask = (netmask: string): number | null => {
  const parts = netmask.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !(part >= 0 && part <= 255))) {
    return null;
  }
  const bits = parts.map((part) => part.toString(2).padStart(8, '0')).join('');
  if (!/^1*0*$/.test(bits)) return null;
  const firstZero = bits.indexOf('0');
  return firstZero === -1 ? 32 : firstZero;
};

const netmaskOf = (prefix: number): string => {
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return [24, 16, 8, 0].map((shift) => (mask >>> shift) & 255).join('.');
};

const readRate = (element: Element | null): NetworkRate | null => {
  const average = integerOf(element ? attribute(element, 'average') : null);
  if (!element || average === null) return null;
  return {
    average,
    peak: integerOf(attribute(element, 'peak')),
    burst: integerOf(attribute(element, 'burst')),
  };
};

const readBandwidth = (parent: Element): NetworkBandwidth => {
  const bandwidth = firstChild(parent, 'bandwidth');
  return {
    inbound: readRate(bandwidth && firstChild(bandwidth, 'inbound')),
    outbound: readRate(bandwidth && firstChild(bandwidth, 'outbound')),
  };
};

const readIp = (ip: Element): NetworkIpSettings | null => {
  const address = attribute(ip, 'address');
  if (!address) return null;
  const family =
    attribute(ip, 'family') === 'ipv6' || address.includes(':')
      ? 'ipv6'
      : 'ipv4';
  const netmask = attribute(ip, 'netmask');
  let prefix = integerOf(attribute(ip, 'prefix'));
  if (prefix === null && netmask) prefix = prefixOfNetmask(netmask);
  if (prefix === null) prefix = family === 'ipv6' ? 64 : 24;
  const dhcp = firstChild(ip, 'dhcp');
  return {
    family,
    address,
    prefix,
    dhcp: dhcp
      ? {
          ranges: childElements(dhcp, 'range').flatMap((range) => {
            const start = attribute(range, 'start');
            const end = attribute(range, 'end');
            return start && end ? [{ start, end }] : [];
          }),
          hosts: childElements(dhcp, 'host').flatMap((host) => {
            const hostIp = attribute(host, 'ip');
            if (!hostIp) return [];
            return [
              {
                mac: attribute(host, 'mac')?.toLowerCase() ?? null,
                name: attribute(host, 'name'),
                ip: hostIp,
              },
            ];
          }),
        }
      : null,
  };
};

const readPortGroup = (group: Element): NetworkPortGroup | null => {
  const name = attribute(group, 'name');
  if (!name) return null;
  const vlan = firstChild(group, 'vlan');
  const tag = vlan && firstChild(vlan, 'tag');
  const bandwidth = readBandwidth(group);
  return {
    name,
    isDefault: attribute(group, 'default') === 'yes',
    vlanTag: integerOf(tag ? attribute(tag, 'id') : null),
    bandwidth: bandwidth.inbound || bandwidth.outbound ? bandwidth : null,
  };
};

/** Reads a network's XML. Throws `XmlParseError` when it is not network XML. */
export const readNetworkConfig = (xml: string): NetworkConfigRead => {
  const root = parseXml(xml, 'network').root;
  const name = textOf(firstChild(root, 'name')) ?? '';
  const uuid = textOf(firstChild(root, 'uuid'));
  const forward = firstChild(root, 'forward');
  const mode = forward ? (attribute(forward, 'mode') ?? 'nat') : 'isolated';
  if (!isEditableMode(mode)) return { name, uuid, settings: null };
  const nat = forward && firstChild(forward, 'nat');
  const port = nat && firstChild(nat, 'port');
  const natStart = integerOf(port ? attribute(port, 'start') : null);
  const natEnd = integerOf(port ? attribute(port, 'end') : null);
  const bridge = firstChild(root, 'bridge');
  const mtu = firstChild(root, 'mtu');
  const domain = firstChild(root, 'domain');
  const dns = firstChild(root, 'dns');
  const ips = childElements(root, 'ip').map(readIp);
  if (ips.some((ip) => ip === null)) return { name, uuid, settings: null };
  const portGroups = childElements(root, 'portgroup').map(readPortGroup);
  if (portGroups.some((group) => group === null)) {
    return { name, uuid, settings: null };
  }
  return {
    name,
    uuid,
    settings: {
      forward: {
        mode,
        device: forward ? attribute(forward, 'dev') : null,
        interfaces: forward
          ? childElements(forward, 'interface').flatMap((item) => {
              const dev = attribute(item, 'dev');
              return dev ? [dev] : [];
            })
          : [],
        natPorts:
          natStart !== null && natEnd !== null
            ? { start: natStart, end: natEnd }
            : null,
      },
      bridge: {
        name: bridge ? attribute(bridge, 'name') : null,
        stp: bridge ? attribute(bridge, 'stp') !== 'off' : true,
        delay: integerOf(bridge ? attribute(bridge, 'delay') : null),
      },
      mtu: integerOf(mtu ? attribute(mtu, 'size') : null),
      domain: {
        name: domain ? attribute(domain, 'name') : null,
        localOnly: domain ? attribute(domain, 'localOnly') === 'yes' : false,
      },
      ips: ips as NetworkIpSettings[],
      dns: {
        enabled: dns ? attribute(dns, 'enable') !== 'no' : true,
        forwarders: dns
          ? childElements(dns, 'forwarder').flatMap((item) => {
              const addr = attribute(item, 'addr');
              return addr ? [addr] : [];
            })
          : [],
        hosts: dns
          ? childElements(dns, 'host').flatMap((host) => {
              const ip = attribute(host, 'ip');
              const hostnames = childElements(host, 'hostname').flatMap(
                (item) => {
                  const text = textOf(item);
                  return text ? [text] : [];
                },
              );
              return ip ? [{ ip, hostnames }] : [];
            })
          : [],
      },
      portGroups: portGroups as NetworkPortGroup[],
      bandwidth: readBandwidth(root),
    },
  };
};

const ensureChild = (
  document: XmlDocument,
  parent: Element,
  name: string,
): Element => {
  const existing = firstChild(parent, name);
  if (existing) return existing;
  const element = document.createElement(name);
  insertElementAfter(parent, element, null);
  return element;
};

const setOrRemove = (
  element: Element,
  name: string,
  value: string | number | null,
): void => {
  if (value === null) removeAttribute(element, name);
  else element.setAttribute(name, String(value));
};

const removeChildren = (parent: Element, name: string): void => {
  for (const child of childElements(parent, name)) removeElement(child);
};

const rateElement = (
  document: XmlDocument,
  name: 'inbound' | 'outbound',
  rate: NetworkRate,
): Element => {
  const attributes: Record<string, string> = { average: String(rate.average) };
  if (rate.peak !== null) attributes.peak = String(rate.peak);
  if (rate.burst !== null) attributes.burst = String(rate.burst);
  return document.createElement(name, attributes);
};

const writeBandwidth = (
  document: XmlDocument,
  parent: Element,
  bandwidth: NetworkBandwidth | null,
): void => {
  const existing = firstChild(parent, 'bandwidth');
  if (!bandwidth || (!bandwidth.inbound && !bandwidth.outbound)) {
    if (existing) removeElement(existing);
    return;
  }
  const element = existing ?? ensureChild(document, parent, 'bandwidth');
  removeChildren(element, 'inbound');
  removeChildren(element, 'outbound');
  if (bandwidth.inbound) {
    element.appendChild(rateElement(document, 'inbound', bandwidth.inbound));
  }
  if (bandwidth.outbound) {
    element.appendChild(rateElement(document, 'outbound', bandwidth.outbound));
  }
};

/** The `<host>` element of a fixed DHCP lease. */
export const dhcpHostElement = (
  document: XmlDocument,
  host: NetworkDhcpHost,
): Element => {
  const attributes: Record<string, string> = {};
  if (host.mac) attributes.mac = host.mac;
  if (host.name) attributes.name = host.name;
  attributes.ip = host.ip;
  return document.createElement('host', attributes);
};

const rangeElement = (document: XmlDocument, range: DhcpRange): Element =>
  document.createElement('range', { start: range.start, end: range.end });

const dnsHostElement = (
  document: XmlDocument,
  host: NetworkDnsHost,
): Element => {
  const element = document.createElement('host', { ip: host.ip });
  for (const hostname of host.hostnames) {
    element.appendChild(document.createTextElement('hostname', hostname));
  }
  return element;
};

const portGroupElement = (
  document: XmlDocument,
  group: NetworkPortGroup,
  existing: Element | null,
): Element => {
  const element =
    existing ?? document.createElement('portgroup', { name: group.name });
  element.setAttribute('name', group.name);
  setOrRemove(element, 'default', group.isDefault ? 'yes' : null);
  const vlan = firstChild(element, 'vlan');
  if (group.vlanTag === null) {
    if (vlan) removeElement(vlan);
  } else {
    const target = vlan ?? ensureChild(document, element, 'vlan');
    removeChildren(target, 'tag');
    target.appendChild(
      document.createElement('tag', { id: String(group.vlanTag) }),
    );
  }
  writeBandwidth(document, element, group.bandwidth);
  return element;
};

const writeIp = (
  document: XmlDocument,
  element: Element,
  ip: NetworkIpSettings,
): void => {
  element.setAttribute('address', ip.address);
  if (ip.family === 'ipv6') {
    element.setAttribute('family', 'ipv6');
    removeAttribute(element, 'netmask');
    element.setAttribute('prefix', String(ip.prefix));
  } else {
    removeAttribute(element, 'family');
    removeAttribute(element, 'prefix');
    element.setAttribute('netmask', netmaskOf(ip.prefix));
  }
  const dhcp = firstChild(element, 'dhcp');
  if (!ip.dhcp) {
    if (dhcp) removeElement(dhcp);
    return;
  }
  const target = dhcp ?? ensureChild(document, element, 'dhcp');
  removeChildren(target, 'range');
  removeChildren(target, 'host');
  const bootp = firstChild(target, 'bootp');
  for (const range of ip.dhcp.ranges) {
    target.insertBefore(rangeElement(document, range), bootp);
  }
  for (const host of ip.dhcp.hosts) {
    target.insertBefore(dhcpHostElement(document, host), bootp);
  }
};

const writeForward = (
  document: XmlDocument,
  root: Element,
  settings: NetworkSettings,
): void => {
  const { forward } = settings;
  const existing = firstChild(root, 'forward');
  if (forward.mode === 'isolated') {
    if (existing) removeElement(existing);
    return;
  }
  const element = existing ?? ensureChild(document, root, 'forward');
  element.setAttribute('mode', forward.mode);
  setOrRemove(element, 'dev', forward.device);
  const nat = firstChild(element, 'nat');
  if (forward.mode === 'nat' && forward.natPorts) {
    const target = nat ?? ensureChild(document, element, 'nat');
    removeChildren(target, 'port');
    target.appendChild(
      document.createElement('port', {
        start: String(forward.natPorts.start),
        end: String(forward.natPorts.end),
      }),
    );
  } else if (nat) {
    removeChildren(nat, 'port');
    if (forward.mode !== 'nat' || childElements(nat).length === 0) {
      removeElement(nat);
    }
  }
  removeChildren(element, 'interface');
  for (const dev of forward.interfaces) {
    element.appendChild(document.createElement('interface', { dev }));
  }
};

const writeBridge = (
  document: XmlDocument,
  root: Element,
  settings: NetworkSettings,
): void => {
  const existing = firstChild(root, 'bridge');
  const direct =
    isDirectMode(settings.forward.mode) ||
    (settings.forward.mode === 'bridge' &&
      settings.forward.interfaces.length > 0);
  if (direct) {
    if (existing) removeElement(existing);
    return;
  }
  const element = existing ?? ensureChild(document, root, 'bridge');
  setOrRemove(element, 'name', settings.bridge.name);
  if (settings.forward.mode === 'bridge') {
    // A host bridge is managed outside libvirt: STP and delay are not libvirt's to set.
    removeAttribute(element, 'stp');
    removeAttribute(element, 'delay');
    return;
  }
  element.setAttribute('stp', settings.bridge.stp ? 'on' : 'off');
  setOrRemove(element, 'delay', settings.bridge.delay);
};

const writeDns = (
  document: XmlDocument,
  root: Element,
  settings: NetworkSettings,
): void => {
  const existing = firstChild(root, 'dns');
  const { dns } = settings;
  if (carriesNoAddresses(settings)) {
    if (existing) removeElement(existing);
    return;
  }
  const empty = dns.enabled && !dns.forwarders.length && !dns.hosts.length;
  if (!existing && empty) return;
  const element = existing ?? ensureChild(document, root, 'dns');
  setOrRemove(element, 'enable', dns.enabled ? null : 'no');
  removeChildren(element, 'forwarder');
  removeChildren(element, 'host');
  if (dns.enabled) {
    for (const addr of dns.forwarders) {
      element.appendChild(document.createElement('forwarder', { addr }));
    }
    for (const host of dns.hosts) {
      element.appendChild(dnsHostElement(document, host));
    }
  }
  if (childElements(element).length === 0 && dns.enabled) {
    removeElement(element);
  }
};

/**
 * Writes the settings into a network's XML and returns it. Elements and
 * attributes the settings do not cover are kept, and so are the name and UUID.
 */
export const applyNetworkSettings = (
  xml: string,
  settings: NetworkSettings,
): string => {
  const document = parseXml(xml, 'network');
  const root = document.root;
  writeForward(document, root, settings);
  writeBridge(document, root, settings);

  const mtu = firstChild(root, 'mtu');
  if (settings.mtu === null) {
    if (mtu) removeElement(mtu);
  } else {
    (mtu ?? ensureChild(document, root, 'mtu')).setAttribute(
      'size',
      String(settings.mtu),
    );
  }

  const domain = firstChild(root, 'domain');
  if (settings.domain.name === null || carriesNoAddresses(settings)) {
    if (domain) removeElement(domain);
  } else {
    const element = domain ?? ensureChild(document, root, 'domain');
    element.setAttribute('name', settings.domain.name);
    setOrRemove(element, 'localOnly', settings.domain.localOnly ? 'yes' : null);
  }

  writeDns(document, root, settings);
  writeBandwidth(document, root, settings.bandwidth);

  const groups = new Map(
    childElements(root, 'portgroup').map((element) => [
      attribute(element, 'name') ?? '',
      element,
    ]),
  );
  const kept = new Set<Element>();
  for (const group of settings.portGroups) {
    const existing = groups.get(group.name) ?? null;
    const element = portGroupElement(document, group, existing);
    if (!existing) insertElementAfter(root, element, null);
    kept.add(element);
  }
  for (const element of groups.values()) {
    if (!kept.has(element)) removeElement(element);
  }

  const ipElements = childElements(root, 'ip');
  const ips = carriesNoAddresses(settings) ? [] : settings.ips;
  ips.forEach((ip, index) => {
    const existing = ipElements[index];
    const sameFamily =
      existing &&
      (attribute(existing, 'family') === 'ipv6') === (ip.family === 'ipv6');
    if (existing && sameFamily) {
      writeIp(document, existing, ip);
      return;
    }
    const element = document.createElement('ip');
    writeIp(document, element, ip);
    if (existing) {
      root.replaceChild(element, existing);
      ipElements[index] = element;
    } else {
      insertElementAfter(root, element, null);
    }
  });
  for (const extra of ipElements.slice(ips.length)) removeElement(extra);

  return document.serialize();
};

/** Sets the name and UUID of hand-written XML to the network's own. Returns null when they differ. */
export const keepIdentity = (
  xml: string,
  name: string,
  uuid: string,
): string | null => {
  const document = parseXml(xml, 'network');
  const root = document.root;
  const nameElement = firstChild(root, 'name');
  if (textOf(nameElement) !== name) return null;
  const uuidElement = firstChild(root, 'uuid');
  const written = textOf(uuidElement);
  if (written !== null && written.toLowerCase() !== uuid.toLowerCase()) {
    return null;
  }
  if (!uuidElement && nameElement) {
    insertElementAfter(
      root,
      document.createTextElement('uuid', uuid),
      nameElement,
    );
  }
  return document.serialize();
};

const sameJson = (left: unknown, right: unknown): boolean =>
  JSON.stringify(left) === JSON.stringify(right);

const hostKey = (host: NetworkDhcpHost): string =>
  host.mac ?? `name:${host.name ?? host.ip}`;

const elementXml = (element: Element): string => serializeElement(element);

const diffList = <T>(
  before: readonly T[],
  after: readonly T[],
  key: (item: T) => string,
  build: (item: T) => string,
  section: NetworkLiveUpdate['section'],
  parentIndex: number,
): NetworkLiveUpdate[] => {
  const updates: NetworkLiveUpdate[] = [];
  const next = new Map(after.map((item) => [key(item), item]));
  const previous = new Map(before.map((item) => [key(item), item]));
  for (const [id, item] of previous) {
    const replacement = next.get(id);
    if (!replacement) {
      updates.push({
        command: 'delete',
        section,
        parentIndex,
        xml: build(item),
      });
    } else if (!sameJson(item, replacement)) {
      updates.push({
        command: 'modify',
        section,
        parentIndex,
        xml: build(replacement),
      });
    }
  }
  for (const [id, item] of next) {
    if (!previous.has(id)) {
      updates.push({ command: 'add', section, parentIndex, xml: build(item) });
    }
  }
  return updates;
};

/**
 * The updates that bring a running network from `live` to `next` without a
 * restart, or null when anything else changed: libvirt can change fixed
 * leases, DHCP ranges, DNS hosts and port groups of a running network only.
 */
export const liveUpdatesBetween = (
  live: NetworkSettings,
  next: NetworkSettings,
): NetworkLiveUpdate[] | null => {
  const frame = (settings: NetworkSettings) => ({
    ...settings,
    ips: settings.ips.map((ip) => ({ ...ip, dhcp: ip.dhcp !== null })),
    dns: { ...settings.dns, hosts: [] },
    portGroups: [],
  });
  if (!sameJson(frame(live), frame(next))) return null;
  const document = parseXml('<network/>', 'network');
  const updates: NetworkLiveUpdate[] = [];
  next.ips.forEach((ip, index) => {
    const before = live.ips[index]?.dhcp;
    if (!ip.dhcp || !before) return;
    updates.push(
      ...diffList(
        before.ranges,
        ip.dhcp.ranges,
        (range) => `${range.start}-${range.end}`,
        (range) => elementXml(rangeElement(document, range)),
        'dhcp-range',
        index,
      ),
      ...diffList(
        before.hosts,
        ip.dhcp.hosts,
        hostKey,
        (host) => elementXml(dhcpHostElement(document, host)),
        'dhcp-host',
        index,
      ),
    );
  });
  updates.push(
    ...diffList(
      live.dns.hosts,
      next.dns.hosts,
      (host) => host.ip,
      (host) => elementXml(dnsHostElement(document, host)),
      'dns-host',
      -1,
    ),
    ...diffList(
      live.portGroups,
      next.portGroups,
      (group) => group.name,
      (group) => elementXml(portGroupElement(document, group, null)),
      'portgroup',
      -1,
    ),
  );
  // Deletions first, so a range or lease can move without overlapping itself.
  const order = { delete: 0, modify: 1, add: 2 } as const;
  return updates.sort(
    (left, right) => order[left.command] - order[right.command],
  );
};
