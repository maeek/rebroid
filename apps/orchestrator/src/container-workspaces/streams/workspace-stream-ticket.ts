import type { IncomingHttpHeaders } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';

/** 32 random bytes in base64url: a ticket, or the token of a stream in its workspace. */
export const newStreamSecret = () => randomBytes(32).toString('base64url');

const ticketPattern = /^[\w-]{43}$/;

/** What Rebroid keeps of a ticket. */
export const digestOfTicket = (ticket: string) =>
  createHash('sha256').update(ticket).digest('hex');

export const selkiesProtocol = 'selkies';
const tokenProtocol = /^selkies\.token\.([\w-]{1,100})$/;

/** The WebSocket protocols a browser offers, in its order. */
export const offeredProtocols = (headers: IncomingHttpHeaders) =>
  (headers['sec-websocket-protocol'] ?? '')
    .split(',')
    .map((protocol) => protocol.trim());

/** The ticket in the protocols of an upgrade, where the Selkies client puts its token. */
export const ticketOfUpgrade = (headers: IncomingHttpHeaders) => {
  const protocols = offeredProtocols(headers);
  if (!protocols.includes(selkiesProtocol)) return null;
  for (const protocol of protocols) {
    const encoded = tokenProtocol.exec(protocol)?.[1];
    if (!encoded) continue;
    const ticket = Buffer.from(encoded, 'base64url').toString('latin1');
    return ticketPattern.test(ticket) ? ticket : null;
  }
  return null;
};

/** The ticket in the `Authorization` header of a request. */
export const ticketOfRequest = ({ authorization }: IncomingHttpHeaders) => {
  const ticket = /^Bearer (.+)$/i.exec(authorization ?? '')?.[1];
  return ticket && ticketPattern.test(ticket) ? ticket : null;
};
