import type { MachineDetail } from '../contracts/libvirt-machine';

const escape = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll("'", '&apos;')
    .replaceAll('"', '&quot;');

const diskXml = (disk: MachineDetail['disks'][number]): string[] => {
  const { source } = disk;
  const volume = source?.kind === 'volume';
  const lines = [
    `    <disk type='${volume ? 'volume' : 'file'}' device='${disk.device}'>`,
    `      <driver name='qemu' type='qcow2'/>`,
  ];
  if (source?.kind === 'file') {
    lines.push(`      <source file='${escape(source.path)}'/>`);
  } else if (source?.kind === 'volume') {
    lines.push(
      `      <source pool='${escape(source.pool)}' volume='${escape(source.volume)}'/>`,
    );
  }
  lines.push(
    `      <target dev='${escape(disk.target)}'${disk.bus ? ` bus='${escape(disk.bus)}'` : ''}/>`,
    `    </disk>`,
  );
  return lines;
};

const interfaceXml = (nic: MachineDetail['interfaces'][number]): string[] => {
  const { attachment } = nic;
  const kind = attachment.kind === 'bridge' ? 'bridge' : 'network';
  const name =
    attachment.kind === 'bridge'
      ? attachment.bridge
      : attachment.kind === 'network'
        ? attachment.network
        : 'default';
  return [
    `    <interface type='${kind}'>`,
    `      <mac address='${escape(nic.mac)}'/>`,
    `      <source ${kind}='${escape(name)}'/>`,
    ...(nic.model ? [`      <model type='${escape(nic.model)}'/>`] : []),
    `    </interface>`,
  ];
};

const graphicsXml = (graphics: MachineDetail['graphics'][number]): string[] => {
  const { listen } = graphics;
  const address = listen.kind === 'address' ? listen.address : '127.0.0.1';
  const lines = [
    `    <graphics type='${escape(graphics.type)}'${
      listen.kind === 'address'
        ? ` port='${listen.port ?? -1}' autoport='${listen.port === null ? 'yes' : 'no'}' listen='${escape(address)}'`
        : ''
    }>`,
  ];
  if (listen.kind === 'address') {
    lines.push(`      <listen type='address' address='${escape(address)}'/>`);
  } else if (listen.kind === 'socket') {
    lines.push(`      <listen type='socket'/>`);
  }
  lines.push(`    </graphics>`);
  return lines;
};

/** A domain definition that says what a fake machine's details say, with no console password. */
export const fakeDefinitionXml = (detail: MachineDetail): string =>
  [
    `<domain type='kvm'>`,
    `  <name>${escape(detail.name)}</name>`,
    `  <uuid>${detail.uuid}</uuid>`,
    `  <memory unit='KiB'>${Math.round((detail.memoryBytes ?? 0) / 1024)}</memory>`,
    `  <vcpu>${detail.vcpus ?? 1}</vcpu>`,
    `  <devices>`,
    ...detail.disks.flatMap(diskXml),
    ...detail.interfaces.flatMap(interfaceXml),
    ...detail.graphics.flatMap(graphicsXml),
    `  </devices>`,
    `</domain>`,
  ].join('\n');
