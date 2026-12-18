import type { NetworkDefinition } from '../contracts/libvirt-network';

const escapeXml = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

/** The libvirt netmask text of an IPv4 prefix length. */
export const netmaskOf = (prefix: number): string => {
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return [24, 16, 8, 0].map((shift) => (mask >>> shift) & 255).join('.');
};

/** The network XML for a definition. Every value is escaped. */
export const networkDefinitionXml = (definition: NetworkDefinition): string => {
  const { name, forward, bridge, ipv4 } = definition;
  const lines = [
    '<network>',
    `  <name>${escapeXml(name)}</name>`,
    ...(forward === 'nat' ? ["  <forward mode='nat'/>"] : []),
    ...(bridge ? [`  <bridge name='${escapeXml(bridge)}'/>`] : []),
    `  <ip address='${escapeXml(ipv4.address)}' netmask='${netmaskOf(ipv4.prefix)}'>`,
    ...(ipv4.dhcp
      ? [
          '    <dhcp>',
          `      <range start='${escapeXml(ipv4.dhcp.start)}' end='${escapeXml(ipv4.dhcp.end)}'/>`,
          '    </dhcp>',
        ]
      : []),
    '  </ip>',
    '</network>',
  ];
  return lines.join('\n');
};
