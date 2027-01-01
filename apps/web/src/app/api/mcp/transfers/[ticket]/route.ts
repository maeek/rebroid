import { answerTransfer } from '@/server/mcp/transfers'

/** The edge sends the secret in a header and this in its place, so that it is in no path that something could log. */
const ticketInHeader = 'use'

const handle = async (request: Request, { params }: { params: Promise<{ ticket: string }> }) => {
  const { ticket } = await params
  const secret = ticket === ticketInHeader ? request.headers.get('x-rebroid-transfer-ticket') : ticket
  return answerTransfer(request, secret ?? '')
}

export const runtime = 'nodejs'

export { handle as GET, handle as POST }
