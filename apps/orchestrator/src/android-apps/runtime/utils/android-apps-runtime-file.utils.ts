import { posix } from 'node:path';

export const runtimeFileEntry = (
  name: string,
  path: string,
  type: 'file' | 'directory',
  sizeBytes: number | null,
  modifiedSeconds = Math.floor(Date.now() / 1000),
) => ({
  name,
  path,
  type,
  sizeBytes: type === 'file' ? sizeBytes : null,
  itemCount: null,
  modifiedAt:
    modifiedSeconds > 0 ? new Date(modifiedSeconds * 1000).toJSON() : null,
});

export const uploadedRuntimeFile = (
  directory: string,
  name: string,
  sizeBytes: number,
) => ({
  uploaded: true,
  name,
  path: posix.join(directory, name),
  type: 'file' as const,
  sizeBytes,
  itemCount: null,
  modifiedAt: new Date().toISOString(),
});
