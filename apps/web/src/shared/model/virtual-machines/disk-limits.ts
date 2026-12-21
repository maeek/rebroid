/** A disk's I/O limit fields, per second; null means no limit. */
export const diskLimitFields = [
  'totalBytesSec',
  'readBytesSec',
  'writeBytesSec',
  'totalIopsSec',
  'readIopsSec',
  'writeIopsSec'
] as const

export type DiskLimitField = (typeof diskLimitFields)[number]

/** The total limit and the read and write limits of one measure. Libvirt takes the total or the other two. */
export const diskLimitGroups = [
  ['totalBytesSec', 'readBytesSec', 'writeBytesSec'],
  ['totalIopsSec', 'readIopsSec', 'writeIopsSec']
] as const satisfies readonly (readonly [DiskLimitField, DiskLimitField, DiskLimitField])[]

export const isDiskLimitField = (key: string): key is DiskLimitField =>
  (diskLimitFields as readonly string[]).includes(key)

/** Byte limits are entered in MiB/s. */
export const bytesPerMebibyte = 1024 * 1024

export const isByteLimit = (field: DiskLimitField) => field.endsWith('BytesSec')
