import { runtimeFileUploadLimit } from '@rebroid/core/android/redroid-runtime'
import { headers as requestHeaders } from 'next/headers'
import 'server-only'
import { z } from 'zod'
import { toActionError } from '@/server/actions/safe-action'
import { recordAuditEvent } from '@/server/audit/events'
import { reauthorizeApiToken, type ApiTokenActor } from '@/server/auth/api-tokens'
import { requireToken, withOperationActor, type OperationActor } from '@/server/auth/operation-actor'
import { PublicActionError } from '@/server/errors/public-action-error'
import { clientAddressFromHeaders, clientNetwork } from '@/server/http/client-address'
import { requestOrigin } from '@/server/http/csrf'
import { fileDownload } from '@/server/http/file-download'
import { getRequestId } from '@/server/observability/request-id'
import { assertCanUploadApk, uploadApkWithToken } from '@/server/orchestrator/applications/apk-upload'
import { apkUploadLimits } from '@/server/orchestrator/applications/apk-upload-limits'
import { assertCanTransferApplicationFiles } from '@/server/orchestrator/applications/runtime-file-access'
import {
  downloadRuntimeFile,
  runtimeFileDownloadBytes,
  uploadRuntimeFile
} from '@/server/orchestrator/applications/runtime-file-transfers'
import { assertAssistantMay } from '@/server/orchestrator/automations/assistant-rules'
import { requireFeature } from '@/server/orchestrator/features'
import { assertScopesBesides } from '@/server/public-api/assistant-rule'
import { errorResponse } from '@/server/public-api/error-response'
import { besidesDeviceContent } from '@/server/public-api/operation'
import { consumeRateLimit } from '@/server/rate-limit/in-memory'
import { mcpPath, type ApiTokenScope } from '@/shared/contracts/api-token'
import { findTicket, openTicket, type Transfer } from './transfer-tickets'
import type { AssistantRuleId } from '@/shared/model/settings/assistant-rules'

type Kind = Transfer['kind']
type TransferOf<K extends Kind> = Extract<Transfer, { kind: K }>
type Definition<K extends Kind> = {
  method: 'GET' | 'POST'
  /** As the operation that hands out the address. */
  scope: ApiTokenScope
  besides?: readonly ApiTokenScope[]
  rules: (transfer: TransferOf<K>) => AssistantRuleId[]
  maximumBytes: number
  /** What `curl` does besides the address. */
  curl: string
  /** Whether the account may do it to this target. */
  check: (transfer: TransferOf<K>, actor: ApiTokenActor) => unknown
  run: (transfer: TransferOf<K>, actor: ApiTokenActor, request: Request) => Promise<Response>
}

const uploadedApk = z.object({
  id: z.string(),
  originalName: z.string(),
  displayName: z.string().nullable(),
  packageName: z.string().nullable(),
  sizeBytes: z.number()
})
const uploadedFile = z.object({ name: z.string(), path: z.string(), sizeBytes: z.number().nullable() })

const definitions: { [K in Kind]: Definition<K> } = {
  apkUpload: {
    method: 'POST',
    scope: 'apks:write',
    rules: () => ['apk.upload'],
    maximumBytes: apkUploadLimits.maxBytes,
    curl: '-F apk=@app.apk',
    check: (_, actor) => assertCanUploadApk(actor),
    run: async (_, actor, request) =>
      Response.json(uploadedApk.parse(await uploadApkWithToken(request, actor)), { status: 201 })
  },
  fileUpload: {
    method: 'POST',
    scope: 'apps:write',
    besides: besidesDeviceContent,
    rules: ({ overwrite }) => (overwrite ? ['android.files', 'android.deleteFiles'] : ['android.files']),
    maximumBytes: runtimeFileUploadLimit.bytes,
    curl: '-F file=@report.pdf',
    check: ({ id }) => assertCanTransferApplicationFiles(id),
    run: async (transfer, _, request) =>
      Response.json(uploadedFile.parse(await uploadRuntimeFile(transfer, request)), { status: 201 })
  },
  fileDownload: {
    method: 'GET',
    scope: 'apps:write',
    besides: besidesDeviceContent,
    rules: () => ['android.files'],
    maximumBytes: runtimeFileDownloadBytes,
    curl: '-OJ',
    check: ({ id }) => assertCanTransferApplicationFiles(id),
    run: async ({ id, path }, _, request) => {
      const { name, dataUrl } = await downloadRuntimeFile(id, path, request.signal)
      const content = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')
      return fileDownload(new Response(content, { headers: { 'content-length': String(content.byteLength) } }), name)
    }
  }
}
/** The table is keyed by kind, so each definition receives its own transfer. */
const definitionOf = ({ kind }: Transfer) => definitions[kind] as Definition<Kind>

const assertMayTransfer = async (transfer: Transfer, actor: ApiTokenActor) => {
  const { rules, check, besides } = definitionOf(transfer)
  assertScopesBesides(actor.scopes, { besides })
  for (const rule of rules(transfer)) assertAssistantMay(actor, rule)
  await requireFeature('feature.android', 'api')
  await check(transfer, actor)
}

const audit = (
  step: 'create' | 'use',
  { tokenId, ownerUserId }: Pick<ApiTokenActor, 'tokenId' | 'ownerUserId'>,
  transfer: Transfer,
  failure?: { reason: string; requestId: string }
) => {
  const { kind, ...target } = transfer
  recordAuditEvent({
    actorUserId: ownerUserId,
    category: 'api',
    action: `api.transfer.${step}`,
    resourceType: 'api_access',
    resourceId: tokenId,
    ...(failure && { outcome: 'failure' as const }),
    details: { transfer: kind, ...target, ...failure }
  })
}

/** Where the caller reaches Rebroid, as the edge passes it on, or nothing outside of a request. */
const consoleOrigin = async () => {
  try {
    return requestOrigin({ headers: await requestHeaders(), nextUrl: { host: '', protocol: 'http:' } })
  } catch {
    return null
  }
}

export const transferAddress = z.object({
  method: z.enum(['GET', 'POST']),
  url: z.string().describe('A secret: whoever has it can use it once. A path alone is on the address of this server.'),
  expiresAt: z.string(),
  maximumBytes: z.number(),
  example: z.string().describe('Add `--cacert` when the system does not trust the certificate of Rebroid.')
})

/** An address for one file, for what does not fit into the answer of a tool. */
export const createTransfer = async (given: OperationActor, transfer: Transfer) => {
  const actor = requireToken(given)
  if (!consumeRateLimit('transfer-open:' + actor.tokenId, 60, 10 * 60_000))
    throw new PublicActionError('Too many transfers. Try again later.', { code: 'rate_limited', status: 429 })
  await assertMayTransfer(transfer, actor)
  const { method, maximumBytes, curl } = definitionOf(transfer)
  const { secret, expiresAt } = openTicket(actor, transfer)
  audit('create', actor, transfer)
  const url = `${(await consoleOrigin()) ?? ''}${mcpPath}/transfers/${secret}`
  return {
    method,
    url,
    expiresAt: new Date(expiresAt).toISOString(),
    maximumBytes,
    example: `curl --fail-with-body ${curl} '${url}'`
  }
}

const runTransfer = async (request: Request, secret: string) => {
  if (request.headers.has('origin') || request.headers.has('cookie'))
    throw new PublicActionError('Use this address from a program, not from a web page.', {
      code: 'forbidden',
      status: 403
    })
  if (!consumeRateLimit('transfer-use:' + clientNetwork(clientAddressFromHeaders(request.headers)), 60, 60_000))
    throw new PublicActionError('Too many requests. Wait a minute.', { code: 'rate_limited', status: 429 })
  const ticket = findTicket(secret)
  if (!ticket)
    throw new PublicActionError('This address was used, has expired or never existed. Ask for a new one.', {
      code: 'not_found',
      status: 404
    })
  const { transfer, ownerUserId, tokenId } = ticket
  const { method, scope, run } = definitionOf(transfer)
  if (request.method !== method)
    throw new PublicActionError(`Use this address with ${method}.`, { code: 'validation', status: 405 })
  // Before anything that waits, so that of two requests only one gets it.
  ticket.take()
  try {
    const actor = reauthorizeApiToken(ownerUserId, tokenId, scope)
    const answer = await withOperationActor(actor, async () => {
      await assertMayTransfer(transfer, actor)
      return run(transfer, actor, request)
    })
    audit('use', actor, transfer)
    return answer
  } catch (error) {
    const requestId = await getRequestId(request.headers.get('x-request-id'))
    audit('use', ticket, transfer, { reason: toActionError(error, requestId).message, requestId })
    throw error
  }
}

/** Sends or receives the file that an address is for. The address is the credential, so no log and no answer names it. */
export const answerTransfer = async (request: Request, secret: string) => {
  const requestId = await getRequestId(request.headers.get('x-request-id'))
  const headers = new Headers({ 'x-request-id': requestId, 'cache-control': 'no-store' })
  try {
    const answer = await runTransfer(request, secret)
    for (const [name, value] of headers) answer.headers.set(name, value)
    return answer
  } catch (error) {
    return errorResponse(toActionError(error, requestId), requestId, headers)
  }
}
