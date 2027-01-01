import 'server-only'
import { toActionError } from '@/server/actions/safe-action'
import { recordAuditEvent } from '@/server/audit/events'
import { withOperationActor, type OperationActor } from '@/server/auth/operation-actor'
import { forbiddenError } from '@/server/auth/permission-errors'
import { PublicActionError } from '@/server/errors/public-action-error'
import { logger } from '@/server/observability/logger'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { actionByName } from '@/server/public-api/named-actions'
import { runNamedAction } from '@/server/public-api/run-operation'
import { managementSteps, type ManagementStep } from '@/server/public-api/steps/management-steps'
import { outputsOfResult, stepFactsOf } from '@/server/public-api/steps/step-outputs'
import { operationInputOf } from '@/server/public-api/steps/to-operation'
import { followWork } from './follow-work'
import { readAll } from './read-all'
import { actorOfStep, workflowOf } from './step-actor'
import type { LastLine, Working } from './act-stream'
import type { ActRequest } from '@rebroid/core/automation/management/act-contract'
import type { ManagementField } from '@rebroid/core/automation/management/action'

type Outputs = Record<string, unknown>
type Waiting = { say: (now: Working) => void; left: AbortSignal; requestId: string }

const isRecord = (value: unknown): value is Outputs =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const upstreamCodes: readonly string[] = ['upstream_unavailable', 'upstream_error', 'internal']

/** Whether somebody answered with a refusal, in place of no answer or one that nobody understands. */
const isRefusal = (error: unknown) => {
  if (error instanceof OrchestratorRequestError)
    return Boolean(error.details?.retryable) || (!error.details?.transport && error.status >= 400 && error.status < 500)
  if (error instanceof PublicActionError)
    return Boolean(error.retryable) || (!upstreamCodes.includes(error.code) && (error.status ?? 400) < 500)
  return false
}

/** Whether nothing was changed. An action can send several changes, of which a later one is refused. */
const hadNoEffect = (error: unknown, { changes }: OperationActor) => {
  if (changes?.made) return false
  if (isRefusal(error)) return true
  const isKnown = error instanceof OrchestratorRequestError || error instanceof PublicActionError
  return isKnown && changes?.sent === false
}

const partlyDone = ' Part of this step was done.'

const failureOf = (error: unknown, step: ManagementStep, actor: OperationActor, requestId: string): LastLine => {
  const { message } = toActionError(error, requestId)
  if (step.facts.reads || hadNoEffect(error, actor)) return { state: 'failed', certain: true, message }
  return { state: 'failed', certain: false, message: isRefusal(error) ? message + partlyDone : message }
}

const countOf = (outputs: Outputs) => {
  const list = outputs.items ?? outputs.events ?? outputs.files
  return Array.isArray(list) ? list.length : undefined
}

const nameOf = ({ name }: Outputs) => (typeof name === 'string' && name ? ` ${name}` : '')

/** One line for the page of the run. The outputs are beside it. */
const textOf = ({ facts }: ManagementStep, outputs: Outputs) => {
  const count = facts.reads ? countOf(outputs) : undefined
  if (count !== undefined) return `Found ${count}.`
  return facts.creates ? `Created${nameOf(outputs)}.` : 'Done.'
}

const change = async (step: ManagementStep, request: ActRequest, actor: OperationActor, waiting: Waiting) => {
  const { action, createdKind } = step
  const { done, creates } = stepFactsOf(action)
  const input = operationInputOf(step, request.with)
  const answer = await runNamedAction(action, input, actor)
  const given = { ...input.params }
  const own = outputsOfResult(action, createdKind, answer, given)
  if (!done || done === 'at-once') return { ...own, work: undefined }
  const readParams = done.params(answer, given)
  const work = await followWork(done, readParams, actor, waiting)
  if (work.end !== 'done' || done.withoutOutputs || !isRecord(work.read)) return { ...own, work }
  const reader = actionByName.get(done.read)
  const read = reader ? outputsOfResult(reader, undefined, work.read, readParams).outputs : {}
  // What the work made can be known only at its end, such as the file of a backup.
  const created =
    outputsOfResult(action, createdKind, { ...(isRecord(answer) && answer), ...work.read }, given).created ??
    own.created
  return {
    outputs: { ...own.outputs, ...read, ...(creates && created && { [creates.output]: created }) },
    created,
    work
  }
}

const act = async (
  step: ManagementStep,
  request: ActRequest,
  actor: OperationActor,
  waiting: Waiting
): Promise<LastLine> => {
  if (request.origin.trigger === 'webhook' && step.action.administrator)
    throw forbiddenError('A workflow that a webhook starts cannot do what only administrators can.')
  if (step.facts.reads) {
    const input = operationInputOf(step, request.with)
    const answer = await readAll(step.action, input, actor, waiting.left)
    const { outputs } = outputsOfResult(step.action, undefined, answer, input.params)
    return { state: 'done', outputs, text: textOf(step, outputs) }
  }
  const { outputs, created, work } = await change(step, request, actor, waiting)
  if (!work || work.end === 'done')
    return { state: 'done', outputs, text: textOf(step, outputs), ...(created && { created }) }
  // What was created is there although its work failed, so that nothing may create it once more.
  return { state: 'failed', certain: work.end === 'failed' && !created, message: work.reason, outputs }
}

/** The values that the step got for secret fields. */
const secretsOf = (fields: Readonly<Record<string, ManagementField>>, given: Outputs): string[] =>
  Object.entries(given).flatMap(([name, value]) => {
    const field = fields[name]
    if (field?.type === 'object' && isRecord(value)) return secretsOf(field.fields, value)
    return field?.secret && typeof value === 'string' && value ? [value] : []
  })

/** An error can quote what it refuses. */
const withoutSecrets = (line: LastLine, step: ManagementStep | undefined, given: Outputs): LastLine => {
  if (line.state !== 'failed' || !step) return line
  const message = secretsOf(step.facts.fields, given).reduce(
    (text, secret) => text.replaceAll(secret, '[hidden]'),
    line.message
  )
  return { ...line, message }
}

/** What the step named, never what somebody typed. */
const objectsOf = (step: ManagementStep | undefined, given: Outputs) =>
  Object.fromEntries(
    Object.entries(given).flatMap(([name, value]) => {
      if (step?.facts.fields[name]?.type !== 'resource') return []
      const refs = (Array.isArray(value) ? value : [value]).filter(isRecord)
      return [[name, refs.map(({ id, uuid, name: own, hostId }) => ({ id: id ?? uuid ?? own, hostId }))]]
    })
  )

const audit = (request: ActRequest, step: ManagementStep | undefined, line: LastLine) =>
  recordAuditEvent({
    actorUserId: request.ownerUserId,
    category: 'application',
    action: 'automation.step.manage',
    resourceType: 'automation',
    resourceId: request.run.workflowId,
    resourceLabel: request.run.workflowName,
    ...(line.state === 'failed' && { outcome: 'failure' as const }),
    details: {
      uses: request.uses,
      ...objectsOf(step, request.with),
      ...(line.state === 'done' && line.created && { created: line.created }),
      ...(line.state === 'failed' && { result: line.certain ? 'failed' : 'uncertain', reason: line.message }),
      workflow: workflowOf(request)
    }
  })

/** Does one management step for the engine, which has checked the definition but nothing about the account. */
export const actOnStep = async (request: ActRequest, waiting: Waiting): Promise<LastLine> => {
  const step = managementSteps.get(request.uses)
  let actor: OperationActor | undefined
  let line: LastLine
  try {
    actor = await actorOfStep(request)
    if (!step)
      throw new PublicActionError(`This release cannot do "${request.uses}".`, { code: 'validation', status: 400 })
    const acting = actor
    line = await withOperationActor(acting, () => act(step, request, acting, waiting))
  } catch (error) {
    line =
      step && actor
        ? failureOf(error, step, actor, waiting.requestId)
        : { state: 'failed', certain: true, message: toActionError(error, waiting.requestId).message }
    logger.warn('automation.management_step_failed', {
      requestId: waiting.requestId,
      uses: request.uses,
      runId: request.run.id,
      errorName: error instanceof Error ? error.name : 'UnknownError'
    })
  }
  const last = withoutSecrets(line, step, request.with)
  audit(request, step, last)
  return last
}
