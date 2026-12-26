import { remoteDesktopLimits } from '@rebroid/core/contracts/remote-desktop-values'

/** A key in PEM or OpenSSH form, or one of PuTTY. A public key beside it is an easy mistake. */
const privateKeyHeader = /PRIVATE KEY|^PuTTY-User-Key-File/

export type KeyFileProblem = 'keyTooLarge' | 'keyInvalid'

/** Reads the private key that somebody chose. Whether it can be used is up to the orchestrator. */
export const readPrivateKeyFile = async (file: File): Promise<{ text: string } | { problem: KeyFileProblem }> => {
  if (file.size > remoteDesktopLimits.privateKey) return { problem: 'keyTooLarge' }
  const text = await file.text().catch(() => '')
  return privateKeyHeader.test(text) ? { text } : { problem: 'keyInvalid' }
}
