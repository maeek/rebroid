import { expect, it } from 'vitest'
import { isEncryptedKey, readCertificateFile, readPrivateKeyFile } from './key-files'

const openSsh = (cipher: string) => {
  const start = `openssh-key-v1\0\0\0\0${String.fromCharCode(cipher.length)}${cipher}${'\0'.repeat(60)}`
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${btoa(start)}\n-----END OPENSSH PRIVATE KEY-----\n`
}

it('tells a key that needs a passphrase, in every form', () => {
  for (const text of [
    openSsh('aes256-ctr'),
    '-----BEGIN ENCRYPTED PRIVATE KEY-----\nabc',
    '-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\n',
    'PuTTY-User-Key-File-3: ssh-ed25519\nEncryption: aes256-cbc\n'
  ])
    expect(isEncryptedKey(text)).toBe(true)
  for (const text of [
    openSsh('none'),
    '-----BEGIN PRIVATE KEY-----\nabc',
    'PuTTY-User-Key-File-3: ssh-ed25519\nEncryption: none\n',
    ''
  ])
    expect(isEncryptedKey(text)).toBe(false)
})

it('does not take the public key for either file', async () => {
  const file = new File(['ssh-ed25519 AAAA anna@office'], 'id_ed25519.pub')
  expect(await readPrivateKeyFile(file)).toEqual({ problem: 'keyInvalid' })
  expect(await readCertificateFile(file)).toEqual({ problem: 'certificateInvalid' })
  const certificate = 'ssh-ed25519-cert-v01@openssh.com AAAA anna@office\n'
  expect(await readCertificateFile(new File([certificate], 'id_ed25519-cert.pub'))).toEqual({ text: certificate })
})
