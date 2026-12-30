import type { Element } from '@xmldom/xmldom';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { ImportFile } from '../contracts/libvirt-machine-import';
import { isMachineUuid } from '../contracts/libvirt-host';
import { parseLightXml, type LightElement } from '../xml/light-xml';
import {
  attribute,
  childElements,
  firstChild,
  parseXml,
  textOf,
  XmlParseError,
  type XmlDocument,
} from '../xml/xml-document';

/** Far deeper than libvirt's schema goes, and far from what a parser that calls itself can take. */
const MAX_DEPTH = 64;

const isTooDeep = (root: LightElement): boolean => {
  let level = [root];
  for (let depth = 0; depth < MAX_DEPTH; depth += 1) {
    level = level.flatMap(({ children }) => children);
    if (level.length === 0) return false;
  }
  return true;
};

/** A declaration names the encoding of the file, which is text by now. */
const withoutDeclaration = (text: string) =>
  text.replace(/^\uFEFF?\s*(<\?xml[^>]*\?>)?\s*/, '');

const invalid = () =>
  new LibvirtAdapterError('Unsupported', undefined, 'import_unreadable');

/** The definition in a file, or `import_unreadable`. The light parser goes first, because it does not call itself for a nested element. */
export const parseImport = (text: string): XmlDocument => {
  const xml = withoutDeclaration(text);
  try {
    if (isTooDeep(parseLightXml(xml, 'domain'))) throw invalid();
    return parseXml(xml, 'domain');
  } catch (error) {
    if (error instanceof XmlParseError) throw invalid();
    throw error;
  }
};

const foreign = () =>
  new LibvirtAdapterError('Unsupported', undefined, 'import_foreign');

/** Refuses a machine of another hypervisor than QEMU, before the host is asked. */
export const assertQemuMachine = (root: Element) => {
  const os = firstChild(root, 'os');
  const kind = textOf(os && firstChild(os, 'type')) ?? 'hvm';
  const hypervisor = attribute(root, 'type') ?? '';
  if (kind !== 'hvm' || !['kvm', 'qemu'].includes(hypervisor)) throw foreign();
};

/** The address elements of the machine's network cards. */
export const macElements = (root: Element): Element[] => {
  const devices = firstChild(root, 'devices');
  return devices
    ? childElements(devices, 'interface').flatMap((card) =>
        childElements(card, 'mac'),
      )
    : [];
};

export const macOf = (element: Element): string | null =>
  attribute(element, 'address')?.toLowerCase() ?? null;

/** Reads what a file calls its machine. Fails with `import_unreadable` for anything but a domain XML. */
export const readImportFile = (text: string): ImportFile => {
  const { root } = parseImport(text);
  const uuid = textOf(firstChild(root, 'uuid'))?.toLowerCase() ?? null;
  return {
    name: textOf(firstChild(root, 'name')),
    uuid: uuid && isMachineUuid(uuid) ? uuid : null,
    macs: macElements(root).flatMap((element) => macOf(element) ?? []),
  };
};
