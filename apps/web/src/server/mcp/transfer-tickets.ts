import { createHash, randomBytes } from 'node:crypto'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'

/** What an address is for. It cannot be used for anything else. */
export type Transfer =
  | { kind: 'apkUpload' }
  | { kind: 'fileUpload'; id: string; path: string; overwrite: boolean }
  | { kind: 'fileDownload'; id: string; path: string }

type Ticket = { tokenId: string; ownerUserId: string; transfer: Transfer; expiresAt: number }

const validForMs = 10 * 60_000
const mostPerToken = 10
const mostOpen = 200

// The MCP server and the public API open addresses and another route uses them. Each can load a copy of this module.
const runtime = globalThis as typeof globalThis & { rebroidTransferTickets?: Map<string, Ticket> }
const open: Map<string, Ticket> = (runtime.rebroidTransferTickets ??= new Map<string, Ticket>())

const digestOf = (secret: string) => createHash('sha256').update(secret).digest('hex')

const forgetExpired = () => {
  const now = Date.now()
  for (const [digest, { expiresAt }] of open) if (expiresAt <= now) open.delete(digest)
}

/** The secret of a new address, of which only the digest is kept, and when it expires. */
export const openTicket = ({ tokenId, ownerUserId }: Pick<Ticket, 'tokenId' | 'ownerUserId'>, transfer: Transfer) => {
  forgetExpired()
  const ofToken = [...open.values()].filter(ticket => ticket.tokenId === tokenId)
  if (open.size >= mostOpen || ofToken.length >= mostPerToken)
    throw new PublicActionError('Too many unused transfer addresses. Use them or wait until they expire.', {
      code: 'rate_limited',
      status: 429
    })
  const secret = randomBytes(32).toString('base64url')
  const expiresAt = Date.now() + validForMs
  open.set(digestOf(secret), { tokenId, ownerUserId, transfer, expiresAt })
  return { secret, expiresAt }
}

/** The transfer that an address is for, as long as nobody used it. Taking it ends the address, also if the transfer fails. */
export const findTicket = (secret: string) => {
  forgetExpired()
  const digest = digestOf(secret)
  const ticket = open.get(digest)
  return ticket && { ...ticket, take: () => open.delete(digest) }
}
