/** A pool name libvirt accepts here: a letter or digit first, then letters, digits, `.`, `_` and `-`. */
export const storagePoolNamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

export const storagePoolPathMaxLength = 4096

const hasControlCharacter = (text: string) =>
  [...text].some(char => {
    const code = char.charCodeAt(0)
    return code < 0x20 || code === 0x7f
  })

/** Why a draft field is refused; the dialog words each one. */
export type StoragePoolFieldIssue = 'nameRequired' | 'nameInvalid' | 'pathRequired' | 'pathNotAbsolute' | 'pathInvalid'

/** An absolute path with no `..` segment and no control characters. */
export const isStoragePoolTargetPath = (path: string) =>
  path.startsWith('/') &&
  path.length <= storagePoolPathMaxLength &&
  !hasControlCharacter(path) &&
  !path.split('/').includes('..')

export const storagePoolNameIssue = (name: string): StoragePoolFieldIssue | null => {
  if (name === '') return 'nameRequired'
  return storagePoolNamePattern.test(name) ? null : 'nameInvalid'
}

export const storagePoolPathIssue = (path: string): StoragePoolFieldIssue | null => {
  if (path === '') return 'pathRequired'
  if (!path.startsWith('/')) return 'pathNotAbsolute'
  return isStoragePoolTargetPath(path) ? null : 'pathInvalid'
}
