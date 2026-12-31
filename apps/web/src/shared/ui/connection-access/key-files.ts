import { remoteDesktopLimits } from '@rebroid/core/contracts/remote-desktop-values'

/** A key in PEM or OpenSSH form, or one of PuTTY. A public key beside it is an easy mistake. */
const privateKeyHeader = /PRIVATE KEY|^PuTTY-User-Key-File/
/** The one line of a `-cert.pub` file. */
const certificateLine = /^\s*[\w@.-]+-cert-v01@openssh\.com\s+\S+/

export type KeyFileProblem = 'keyTooLarge' | 'keyInvalid' | 'certificateTooLarge' | 'certificateInvalid'

type KeyFile = { text: string } | { problem: KeyFileProblem }

/** Reads the private key that somebody chose. Whether it can be used is up to the orchestrator, here and below. */
export const readPrivateKeyFile = async (file: File): Promise<KeyFile> => {
  if (file.size > remoteDesktopLimits.privateKey) return { problem: 'keyTooLarge' }
  const text = await file.text().catch(() => '')
  return privateKeyHeader.test(text) ? { text } : { problem: 'keyInvalid' }
}

/** Reads the OpenSSH certificate that somebody chose. */
export const readCertificateFile = async (file: File): Promise<KeyFile> => {
  if (file.size > remoteDesktopLimits.certificate) return { problem: 'certificateTooLarge' }
  const text = await file.text().catch(() => '')
  return certificateLine.test(text) ? { text } : { problem: 'certificateInvalid' }
}

const openSshKey = /-----BEGIN OPENSSH PRIVATE KEY-----([\s\S]+)-----END/
/** Where the length of the cipher's name starts, after the magic bytes. */
const cipherAt = 'openssh-key-v1\0'.length
const encryptedHeader = /^(?:-----BEGIN ENCRYPTED PRIVATE KEY|Proc-Type: 4,ENCRYPTED|Encryption: (?!none\b).+)/m

/** Whether a private key opens only with a passphrase. One that does not read counts as open. */
export const isEncryptedKey = (text: string): boolean => {
  const body = openSshKey.exec(text)?.[1]
  if (!body) return encryptedHeader.test(text)
  try {
    const start = atob(body.replace(/\s/g, '').slice(0, 64))
    return !start.startsWith('none', cipherAt + 4)
  } catch {
    return false
  }
}
