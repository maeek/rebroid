import type { Element } from '@xmldom/xmldom';
import type {
  BalloonMemory,
  LifecycleAction,
  LifecycleActions,
  LockFailureAction,
} from '../contracts/libvirt-machine-tuning';
import { bytesOf, integerOf } from '../xml/xml-quantities';
import {
  attribute,
  childElements,
  firstChild,
  parseXml,
  textOf,
} from '../xml/xml-document';

/** An interface of the machine as tuning addresses it. */
export interface TuningInterface {
  /** Lower case. */
  mac: string;
  target: string | null;
}

/** A disk of the machine as tuning addresses it. */
export interface TuningDisk {
  target: string;
  device: string;
}

/** What tuning reads from one domain XML. */
export interface TuningXmlFacts {
  interfaces: TuningInterface[];
  disks: TuningDisk[];
  lifecycle: LifecycleActions;
  balloon: BalloonMemory | null;
  /** The balloon's statistics period in seconds; 0 when not set, null without a balloon. */
  memoryStatsPeriod: number | null;
}

const lifecycleActions: readonly LifecycleAction[] = [
  'destroy',
  'restart',
  'rename-restart',
  'preserve',
  'coredump-destroy',
  'coredump-restart',
];

const lockFailureActions: readonly LockFailureAction[] = [
  'poweroff',
  'restart',
  'pause',
  'ignore',
];

const oneOf = <T extends string>(
  values: readonly T[],
  text: string | null,
): T | null => values.find((value) => value === text) ?? null;

const kibOf = (element: Element | null): number | null => {
  const bytes = bytesOf(element, 'KiB');
  return bytes === null ? null : Math.floor(bytes / 1024);
};

const balloonOf = (root: Element): BalloonMemory | null => {
  const maximumKib = kibOf(firstChild(root, 'memory'));
  if (maximumKib === null) return null;
  return {
    currentKib: kibOf(firstChild(root, 'currentMemory')) ?? maximumKib,
    maximumKib,
  };
};

const statsPeriodOf = (devices: Element | null): number | null => {
  const balloon = devices ? firstChild(devices, 'memballoon') : null;
  if (!balloon || attribute(balloon, 'model') === 'none') return null;
  const stats = firstChild(balloon, 'stats');
  return integerOf(stats ? attribute(stats, 'period') : null) ?? 0;
};

/**
 * Reads a domain XML's interfaces (by MAC), disks (by target), guest event
 * handling, balloon size and statistics period. Throws `XmlParseError` for
 * text that is not a domain.
 */
export const readTuningXml = (xml: string): TuningXmlFacts => {
  const root = parseXml(xml, 'domain').root;
  const devices = firstChild(root, 'devices');
  const interfaces: TuningInterface[] = [];
  const disks: TuningDisk[] = [];
  for (const element of devices ? childElements(devices, 'interface') : []) {
    const macElement = firstChild(element, 'mac');
    const mac = macElement ? attribute(macElement, 'address') : null;
    if (!mac) continue;
    const targetElement = firstChild(element, 'target');
    interfaces.push({
      mac: mac.toLowerCase(),
      target: targetElement ? attribute(targetElement, 'dev') : null,
    });
  }
  for (const element of devices ? childElements(devices, 'disk') : []) {
    const targetElement = firstChild(element, 'target');
    const target = targetElement ? attribute(targetElement, 'dev') : null;
    if (!target) continue;
    disks.push({ target, device: attribute(element, 'device') ?? 'disk' });
  }
  return {
    interfaces,
    disks,
    lifecycle: {
      onPoweroff: oneOf(
        lifecycleActions,
        textOf(firstChild(root, 'on_poweroff')),
      ),
      onReboot: oneOf(lifecycleActions, textOf(firstChild(root, 'on_reboot'))),
      onCrash: oneOf(lifecycleActions, textOf(firstChild(root, 'on_crash'))),
      onLockfailure: oneOf(
        lockFailureActions,
        textOf(firstChild(root, 'on_lockfailure')),
      ),
    },
    balloon: balloonOf(root),
    memoryStatsPeriod: statsPeriodOf(devices),
  };
};
