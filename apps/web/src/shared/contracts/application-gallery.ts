import type { AndroidDeviceGalleryRow } from '@rebroid/core/contracts/android-devices'

export type ApplicationGalleryRow = AndroidDeviceGalleryRow & {
  ownerDisplayName: string | null
}

export type AppGalleryItem = Omit<ApplicationGalleryRow, 'updatedAt'> & {
  updatedAt: Date
  icon: string | null
  running: boolean
}

export const toAppGalleryItem = (row: ApplicationGalleryRow): AppGalleryItem => ({
  ...row,
  updatedAt: new Date(row.updatedAt),
  icon: null,
  running: row.status === 'running'
})
