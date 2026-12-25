/**
 * A fingerprint as other clients show it, so two of them can be compared: a certificate's as pairs of digits, and an
 * SSH host key's as `ssh` prints it.
 */
export const readableFingerprint = (fingerprint: string) =>
  /^[0-9a-f]+$/i.test(fingerprint) ? (fingerprint.toUpperCase().match(/../g)?.join(':') ?? fingerprint) : fingerprint
