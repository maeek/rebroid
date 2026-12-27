/**
 * The field of the orchestrator's first answer that holds the guest's own: a field header, a TPKT of 19 bytes and the
 * start of an X.224 connection confirm. The guest's certificates come after it.
 */
const confirmStart = [0xa6, 0x15, 0x04, 0x13, 0x03, 0x00, 0x00, 0x13, 0x0e, 0xd0]
/** Where the guest's choice of a security protocol is, from the start of the field. */
const choice = { type: 15, protocol: 19, end: 23 }
const negotiationResponse = 2
/** CredSSP, without and with early authorization. */
const checkingProtocols = [2, 8]

/**
 * Whether the guest checks the sign-in before it opens a session, read from the first message on the session's socket.
 * A guest that chose TLS alone, such as xrdp, opens one for a wrong password too and asks again on its own screen. What
 * cannot be read counts as not checked.
 */
export const guestChecksSignIn = (data: unknown): boolean => {
  if (!(data instanceof ArrayBuffer)) return false
  const bytes = new Uint8Array(data)
  const start = bytes.findIndex((_, index) => confirmStart.every((byte, offset) => bytes[index + offset] === byte))
  if (start < 0 || bytes.length < start + choice.end) return false
  if (bytes[start + choice.type] !== negotiationResponse) return false
  return checkingProtocols.includes(new DataView(data).getUint32(start + choice.protocol, true))
}
