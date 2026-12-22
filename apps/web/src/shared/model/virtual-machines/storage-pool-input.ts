import { isHostPath, libvirtNamePattern } from '@rebroid/core/virtual-machines/limits'

/** Why a draft field is refused; the dialog words each one. */
export type StoragePoolFieldIssue = 'nameRequired' | 'nameInvalid' | 'pathRequired' | 'pathNotAbsolute' | 'pathInvalid'

export const storagePoolNameIssue = (name: string): StoragePoolFieldIssue | null => {
  if (name === '') return 'nameRequired'
  return libvirtNamePattern.test(name) ? null : 'nameInvalid'
}

export const storagePoolPathIssue = (path: string): StoragePoolFieldIssue | null => {
  if (path === '') return 'pathRequired'
  if (!path.startsWith('/')) return 'pathNotAbsolute'
  return isHostPath(path) ? null : 'pathInvalid'
}
