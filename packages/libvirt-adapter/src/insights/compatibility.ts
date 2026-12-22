import type { Element } from '@xmldom/xmldom';
import type {
  CompatibilityCheck,
  MachineCompatibility,
  SupportStatus,
} from '../contracts/libvirt-machine-insights';
import {
  deviceCapabilityPaths,
  readDomainDeviceOptions,
} from '../xml/domain-capabilities';
import { readDefinitionXml } from '../xml/machine-definition-xml';
import { integerOf } from '../xml/xml-quantities';
import {
  attribute,
  childElements,
  firstChild,
  parseXml,
  textOf,
} from '../xml/xml-document';

const supportOf = (value: string | null): SupportStatus => {
  if (value === 'yes') return 'supported';
  if (value === 'no') return 'unsupported';
  return 'unknown';
};

/** The values one `<enum name="...">` of a capability lists. */
const enumValues = (element: Element | null, name: string): string[] | null => {
  if (!element) return null;
  const entry = childElements(element, 'enum').find(
    (item) => attribute(item, 'name') === name,
  );
  if (!entry) return null;
  return childElements(entry, 'value')
    .map(textOf)
    .filter((value): value is string => !!value);
};

/**
 * The value a device element has for a capability path: `video.model.type` is
 * the `type` attribute of the `<model>` child, `disk.device` the `device`
 * attribute of the disk itself. Null when the element does not set it.
 */
const valueAt = (element: Element, path: string): string | null => {
  const [, ...rest] = path.split('.');
  let node: Element | null = element;
  for (const name of rest.slice(0, -1)) {
    node = node ? firstChild(node, name) : null;
  }
  return node ? attribute(node, rest.at(-1) ?? '') : null;
};

/** Whether a reported list allows a value: `unknown` when nothing was reported. */
const listed = (
  values: readonly string[] | null | undefined,
  value: string,
): SupportStatus => {
  if (!values) return 'unknown';
  return values.includes(value) ? 'supported' : 'unsupported';
};

const statusIn = (
  options: Record<string, string[]>,
  path: string,
  value: string,
): SupportStatus =>
  listed(Object.hasOwn(options, path) ? options[path] : null, value);

const deviceChecks = (
  domainXml: string,
  options: Record<string, string[]>,
): CompatibilityCheck[] =>
  readDefinitionXml(domainXml).devices.flatMap((device) => {
    const paths = deviceCapabilityPaths[device.kind] ?? [];
    if (!paths.length) return [];
    const element = parseXml(`<devices>${device.xml}</devices>`).root
      .firstChild as Element;
    return paths.flatMap((path) => {
      const value = valueAt(element, path);
      return value === null
        ? []
        : [
            {
              subject: device.id,
              path,
              value,
              status: statusIn(options, path, value),
            },
          ];
    });
  });

/**
 * What the host's hypervisor supports for this machine, from libvirt's domain
 * capabilities for its emulator, architecture, machine type and virtualization
 * type, with the machine's own settings checked against it. A value the
 * capabilities do not mention is `unknown`, never assumed to work.
 */
export const compatibilityOf = (
  domainXml: string,
  capabilitiesXml: string,
): MachineCompatibility => {
  const caps = parseXml(capabilitiesXml, 'domainCapabilities').root;
  const domain = parseXml(domainXml, 'domain').root;
  const options = readDomainDeviceOptions(capabilitiesXml);

  const cpu = firstChild(caps, 'cpu');
  const cpuModes = cpu
    ? childElements(cpu, 'mode').map((mode) => ({
        name: attribute(mode, 'name') ?? 'unknown',
        supported: attribute(mode, 'supported') === 'yes',
        model: textOf(firstChild(mode, 'model')),
      }))
    : [];

  const os = firstChild(caps, 'os');
  const osSupported = os && attribute(os, 'supported') === 'yes';
  const firmware = (osSupported && enumValues(os, 'firmware')) || [];
  const loader = os ? firstChild(os, 'loader') : null;
  const secure =
    loader && attribute(loader, 'supported') === 'yes'
      ? enumValues(loader, 'secure')
      : null;

  const features = firstChild(caps, 'features');
  const vcpu = firstChild(caps, 'vcpu');
  const maxVcpus = vcpu ? integerOf(attribute(vcpu, 'max')) : null;

  const checks: CompatibilityCheck[] = [];
  const domainCpu = firstChild(domain, 'cpu');
  const mode = domainCpu ? attribute(domainCpu, 'mode') : null;
  if (mode) {
    checks.push({
      subject: 'setting:cpu',
      path: 'cpu.mode',
      value: mode,
      status: listed(
        cpu
          ? cpuModes.filter((item) => item.supported).map((item) => item.name)
          : null,
        mode,
      ),
    });
  }
  const vcpus = integerOf(textOf(firstChild(domain, 'vcpu')));
  if (vcpus !== null) {
    let status: SupportStatus = 'unknown';
    if (maxVcpus !== null)
      status = vcpus <= maxVcpus ? 'supported' : 'unsupported';
    checks.push({
      subject: 'setting:vcpus',
      path: 'vcpu.max',
      value: String(vcpus),
      status,
    });
  }
  const domainOs = firstChild(domain, 'os');
  const chosenFirmware = domainOs ? attribute(domainOs, 'firmware') : null;
  if (chosenFirmware) {
    checks.push({
      subject: 'setting:firmware',
      path: 'os.firmware',
      value: chosenFirmware,
      status: listed(firmware.length ? firmware : null, chosenFirmware),
    });
  }
  const domainLoader = domainOs ? firstChild(domainOs, 'loader') : null;
  if (domainLoader && attribute(domainLoader, 'secure') === 'yes') {
    checks.push({
      subject: 'setting:firmware',
      path: 'os.loader.secure',
      value: 'yes',
      status: listed(secure, 'yes'),
    });
  }
  const launch = firstChild(domain, 'launchSecurity');
  const launchType = launch ? attribute(launch, 'type') : null;
  if (launchType) {
    const feature = features ? firstChild(features, launchType) : null;
    checks.push({
      subject: 'setting:launchSecurity',
      path: `features.${launchType}`,
      value: launchType,
      status: feature ? supportOf(attribute(feature, 'supported')) : 'unknown',
    });
  }
  checks.push(...deviceChecks(domainXml, options));

  return {
    target: {
      emulator: textOf(firstChild(caps, 'path')),
      arch: textOf(firstChild(caps, 'arch')),
      machine: textOf(firstChild(caps, 'machine')),
      virtType: textOf(firstChild(caps, 'domain')),
    },
    maxVcpus,
    cpuModes,
    firmware,
    secureBoot: secure ? secure.includes('yes') : null,
    features: features
      ? childElements(features).map((feature) => ({
          name: feature.tagName,
          status: supportOf(attribute(feature, 'supported')),
        }))
      : [],
    options,
    checks,
  };
};
