import { resTablePackageType } from '../types/apk.types';
import { imageMimeType } from './apk-image.utils';
import {
  readBinaryResourceChunks,
  readResourceTableHeader,
  readResourceStringEntries,
  scoreResourceIconPath,
} from './apk-resource-table.utils';

export function readApkResourceMetadata(
  resources: Buffer,
  labelId: number | undefined,
  iconIds: readonly number[],
) {
  let label: string | null = null;
  const icons: { entryName: string; score: number }[] = [];
  const header = readResourceTableHeader(resources);
  if (!header) return { label, icons };

  // Walk requested slots once, in the same order as the on-disk offset table.
  const ids = new Set(iconIds);
  if (labelId !== undefined) ids.add(labelId);
  const sortedIds = [...ids].filter(Number.isInteger).sort((a, b) => a - b);
  for (const chunk of readBinaryResourceChunks(
    resources,
    header.packagesOffset,
  )) {
    if (chunk.type !== resTablePackageType) continue;
    // Android label lookup uses the first matching string in each package.
    let foundLabelInPackage = false;
    for (const entry of readResourceStringEntries(
      resources,
      chunk,
      sortedIds,
    )) {
      if (!label && !foundLabelInPackage && entry.resourceId === labelId) {
        foundLabelInPackage = true;
        label = header.strings[entry.data] || null;
        if (label && !iconIds.length) return { label, icons };
      }
      if (!iconIds.includes(entry.resourceId)) continue;
      const entryName = header.strings[entry.data];
      if (entryName && imageMimeType(entryName.toLowerCase())) {
        icons.push({
          entryName,
          score: scoreResourceIconPath(entryName, entry.density),
        });
      }
    }
  }

  icons.sort((left, right) => right.score - left.score);
  return { label, icons };
}
