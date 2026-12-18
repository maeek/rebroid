/** A volume name an upload creates: a letter or digit first, then letters, digits, `.`, `_` and `-`, at most 128 characters. */
export const volumeNamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

/** The largest image an upload accepts, as the orchestrator enforces it: 512 GiB. */
export const maxVolumeUploadBytes = 512 * 1024 ** 3

/** The image extensions an upload accepts. `img` and `raw` are raw images. */
export const volumeUploadExtensions = ['qcow2', 'raw', 'img', 'iso'] as const

/** Why a draft is refused; the dialog words each one. */
export type VolumeUploadIssue = 'nameRequired' | 'nameInvalid' | 'extensionInvalid' | 'tooLarge' | 'empty'

const extensionOf = (name: string) => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '')

/** The format a volume name stands for, or null when the name is not a safe image name. */
export const volumeUploadFormat = (name: string): 'qcow2' | 'raw' | 'iso' | null => {
  if (!volumeNamePattern.test(name) || name.includes('..')) return null
  const extension = extensionOf(name)
  if (extension === 'qcow2') return 'qcow2'
  if (extension === 'iso') return 'iso'
  return extension === 'raw' || extension === 'img' ? 'raw' : null
}

export const volumeUploadNameIssue = (name: string): VolumeUploadIssue | null => {
  if (name === '') return 'nameRequired'
  if (!volumeNamePattern.test(name) || name.includes('..')) return 'nameInvalid'
  return volumeUploadFormat(name) === null ? 'extensionInvalid' : null
}

export const volumeUploadFileIssue = (sizeBytes: number): VolumeUploadIssue | null => {
  if (sizeBytes < 1) return 'empty'
  return sizeBytes > maxVolumeUploadBytes ? 'tooLarge' : null
}

/** A volume name for a chosen file: its own name when valid, else its name cleaned of unsafe characters. */
export const suggestedVolumeName = (fileName: string) => {
  const cleaned = fileName
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[^A-Za-z0-9]+/, '')
    .slice(0, 128)
  return cleaned
}
