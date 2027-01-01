import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import 'server-only'
import { toActionError } from '@/server/actions/safe-action'
import { getRequestId } from '@/server/observability/request-id'
import { errorResponse } from '@/server/public-api/error-response'
import { admitAssistant } from './access'
import { callTool, instructions, toolsFor } from './tools'
import type { Tool, ToolCall } from './tool'

/** As much as the edge lets through. */
const longestRequest = 256 * 1024

/** The schema of an input without the name of its dialect, which is the one that the protocol assumes. */
const toldSchema = ({ input }: Tool) => {
  const { jsonSchema, ...standard } = input['~standard']
  const told = (options: Parameters<typeof jsonSchema.input>[0]) => {
    const schema = jsonSchema.input(options)
    delete schema.$schema
    return schema
  }
  return { '~standard': { ...standard, jsonSchema: { ...jsonSchema, input: told } } }
}

/** A server for one request, with the tools of its token. */
const serverFor = (call: ToolCall, requestId: string) => {
  const server = new McpServer(
    { name: 'rebroid', title: 'Rebroid', version: '1.0.0' },
    { instructions, capabilities: { tools: { listChanged: false } } }
  )
  for (const tool of toolsFor(call.actor)) {
    const { readOnly, destructive = false, idempotent = readOnly } = tool.hints
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: toldSchema(tool),
        annotations: {
          readOnlyHint: readOnly,
          destructiveHint: destructive,
          idempotentHint: idempotent,
          openWorldHint: true
        }
      },
      input => callTool(tool, input, call, requestId)
    )
  }
  return server
}

/** Answers one request of an AI assistant. Nothing is kept between two of them. */
export const answerAssistant = async (request: Request) => {
  const requestId = await getRequestId(request.headers.get('x-request-id'))
  const headers = new Headers({ 'x-request-id': requestId, 'cache-control': 'no-store' })
  try {
    const call = await admitAssistant(request)
    const { fetch } = createMcpHandler(() => serverFor(call, requestId), {
      maxRequestBodySize: longestRequest,
      // Such a stream would stay open after the token was revoked, and the tools of a token do not change.
      maxSubscriptions: 0
    })
    const answer = await fetch(request)
    // Older clients get a stream. It is read to its end here, while the request and its account still count.
    const body = await answer.arrayBuffer()
    answer.headers.forEach((value, name) => headers.set(name, value))
    headers.set('cache-control', 'no-store')
    return new Response(body.byteLength > 0 ? body : null, { status: answer.status, headers })
  } catch (error) {
    return errorResponse(toActionError(error, requestId), requestId, headers)
  }
}
