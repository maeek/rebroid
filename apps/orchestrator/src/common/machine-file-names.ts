import type { MachineFile } from '@rebroid/core/contracts/machine-files';

/** `report.pdf` as `report (1).pdf`, for a name that is taken. */
export const numberedName = (name: string, number: number) => {
  if (number === 0) return name;
  const dot = name.lastIndexOf('.');
  const end = dot > 0 ? dot : name.length;
  return `${name.slice(0, end)} (${number})${name.slice(end)}`;
};

type Named = Pick<MachineFile, 'kind' | 'name'>;

const isHidden = ({ name }: Named) => name.startsWith('.');

/** Folders first, and hidden ones after the others of their kind. */
export const byKindAndName = (one: Named, other: Named) =>
  Number(one.kind !== 'folder') - Number(other.kind !== 'folder') ||
  Number(isHidden(one)) - Number(isHidden(other)) ||
  one.name.localeCompare(other.name, 'en', { numeric: true });
