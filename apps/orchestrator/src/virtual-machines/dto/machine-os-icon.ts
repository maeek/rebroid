import type { MachineIconKey } from '@rebroid/core/machines/icons';

/** libosinfo id fragments, most specific first, and the icon each reads as. */
const OS_ICONS: readonly (readonly [RegExp, MachineIconKey])[] = [
  [/ubuntu\.com/, 'ubuntu'],
  [/debian\.org/, 'debian'],
  [/fedoraproject\.org/, 'fedora'],
  [/redhat\.com|centos\.org|rockylinux\.org|almalinux\.org/, 'redhat'],
  [/archlinux\.org/, 'arch'],
  [/opensuse\.org|suse\.com/, 'opensuse'],
  [/microsoft\.com\/win/, 'windows'],
  [/freebsd\.org/, 'freebsd'],
  [/android/, 'android'],
  [/\/linux\b|linux\./, 'linux'],
];

/**
 * The icon for a libosinfo id such as `http://ubuntu.com/ubuntu/24.04`, or
 * null when the id is missing or names a system without its own icon.
 */
export const machineIconForOs = (
  osId: string | null,
): MachineIconKey | null => {
  if (!osId) return null;
  const id = osId.toLowerCase();
  return OS_ICONS.find(([pattern]) => pattern.test(id))?.[1] ?? null;
};
