'use server'

import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { egressGatewayIdInput } from '../applications/actions/common/action-input'
import { requireFeature } from '../features'
import { OrchestratorRequestError } from '../request'
import { revalidateOrchestratorPages } from '../shared'
import { orchestratorEgressGatewaysClient } from './client'
import type {
  AttachEgressGatewayInput,
  CreateEgressGatewayInput,
  EgressGatewayAttachOutcome,
  EgressGatewayAttachPlan,
  RebuildEgressGatewayInput,
  UpdateEgressGatewayInput
} from '@/shared/contracts/egress-gateways'

const egressGatewaysFeature = 'feature.egress-gateways'
const gatewayName = z.string().trim().min(1).max(64)
const gatewayTarget = z.strictObject({ id: egressGatewayIdInput })
const containerName = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/)
const createInput = z.strictObject({ name: gatewayName, containerName })
const updateInput = gatewayTarget
  .extend({
    name: gatewayName.optional(),
    containerName: containerName.optional(),
    keepAttached: z.boolean().optional()
  })
  .refine(input => input.name !== undefined || input.containerName !== undefined || input.keepAttached !== undefined, {
    message: 'Change the name, the container or Keep attached.'
  })
const attachInput = gatewayTarget.extend({ keepAttached: z.boolean().optional(), restart: z.boolean().optional() })
const rebuildInput = gatewayTarget.extend({ allowRestart: z.boolean().optional() })
const nameMessages = { fieldMessages: { name: 'Enter a name of up to 64 characters.' } }

/**
 * The egress gateway module words its conflicts (a taken name or container, no free routing table) and its
 * unavailability (the host cannot route, the exit IP check failed) for administrators, so they pass through.
 */
const explainedGatewayFailure = (error: unknown) => {
  if (!(error instanceof OrchestratorRequestError) || error.details?.transport) return error
  const message = error.message.trim()
  if (!message) return error
  if (error.details?.code === 'conflict')
    return new PublicActionError(message, {
      code: 'conflict',
      status: 409,
      fieldErrors: error.details.fields?.length
        ? Object.fromEntries(error.details.fields.map(field => [field, [message]]))
        : undefined
    })
  if (error.details?.code === 'unavailable')
    return new PublicActionError(message, { code: 'upstream_unavailable', status: 503 })
  return error
}

/**
 * Runs a gateway change for a platform administrator and records it in the audit log. Gateways change how
 * devices reach the internet, and the router they add gets network-admin rights in another container.
 */
const runAuditedGatewayAction = async <T>(
  {
    action,
    feature = false,
    resource,
    attemptedId,
    attemptDetails
  }: {
    action: 'create' | 'update' | 'delete' | 'test' | 'attach' | 'rebuild'
    feature?: boolean
    resource: (result: T) => { id: string; label?: string; details?: Record<string, unknown> }
    /** Also records a refused or failed attempt against this gateway, with the failure code only. */
    attemptedId?: string
    /** What the refused or failed attempt asked for, recorded with its failure code. */
    attemptDetails?: Record<string, unknown>
  },
  operation: () => Promise<T>
) => {
  const admin = await requireAdmin()
  if (feature) await requireFeature(egressGatewaysFeature)
  const record = (resourceId: string, label: string | undefined, details: Record<string, unknown> | undefined) =>
    recordAuditEvent({
      actorUserId: admin.id,
      actorLabel: auditActorLabel(admin),
      category: 'network',
      action: `egress_gateway.${action}`,
      resourceType: 'egress_gateway',
      resourceId,
      resourceLabel: label,
      details
    })
  const result = await operation().catch((error: unknown) => {
    if (attemptedId) {
      const code = error instanceof OrchestratorRequestError ? (error.details?.code ?? 'request_failed') : 'failed'
      record(attemptedId, undefined, { ...attemptDetails, succeeded: false, failure: code })
    }
    throw explainedGatewayFailure(error)
  })
  const { id, label, details } = resource(result)
  record(id, label, details)
  revalidateOrchestratorPages()
  return result
}

export const listEgressGatewaysAction = async () =>
  runSafeAction(
    async () => {
      await requireAdmin()
      return orchestratorEgressGatewaysClient.list()
    },
    { fallbackMessage: 'Could not load egress gateways.', logLabel: 'listEgressGatewaysAction failed' }
  )

export const listEgressGatewayCandidatesAction = async () =>
  runSafeAction(
    async () => {
      await requireAdmin()
      await requireFeature(egressGatewaysFeature)
      return orchestratorEgressGatewaysClient.candidates().catch((error: unknown) => {
        throw explainedGatewayFailure(error)
      })
    },
    { fallbackMessage: 'Could not list running containers.', logLabel: 'listEgressGatewayCandidatesAction failed' }
  )

export const createEgressGatewayAction = async (request: CreateEgressGatewayInput) =>
  runSafeAction(
    () => {
      const input = parseActionInput(createInput, request, nameMessages)
      return runAuditedGatewayAction(
        {
          action: 'create',
          feature: true,
          resource: gateway => ({
            id: gateway.id,
            label: gateway.name,
            details: { containerName: gateway.containerName }
          })
        },
        () => orchestratorEgressGatewaysClient.create(input)
      )
    },
    { fallbackMessage: 'Could not add the egress gateway.', logLabel: 'createEgressGatewayAction failed' }
  )

/** Renames a gateway, moves it to another container, or both. */
export const updateEgressGatewayAction = async (requestedId: string, request: UpdateEgressGatewayInput) =>
  runSafeAction(
    () => {
      const { id, ...input } = parseActionInput(updateInput, { ...request, id: requestedId }, nameMessages)
      return runAuditedGatewayAction(
        {
          action: 'update',
          // Moving starts the adapter in another container, and Keep attached lets Rebroid restart containers
          // later; both need the feature. Turning Keep attached off only stops that, so it does not.
          feature: input.containerName !== undefined || input.keepAttached === true,
          attemptedId: id,
          attemptDetails: input,
          resource: gateway => ({ id: gateway.id, label: gateway.name, details: input })
        },
        () => orchestratorEgressGatewaysClient.update(id, input)
      )
    },
    { fallbackMessage: 'Could not save the egress gateway.', logLabel: 'updateEgressGatewayAction failed' }
  )

export const deleteEgressGatewayAction = async (requestedId: string) =>
  runSafeAction(
    () => {
      const { id } = parseActionInput(gatewayTarget, { id: requestedId })
      return runAuditedGatewayAction({ action: 'delete', resource: () => ({ id }), attemptedId: id }, () =>
        orchestratorEgressGatewaysClient.remove(id)
      )
    },
    { fallbackMessage: 'Could not delete the egress gateway.', logLabel: 'deleteEgressGatewayAction failed' }
  )

export const deleteEgressGatewaysAction = async (gatewayIds: string[]) =>
  runBulk(gatewayIds, deleteEgressGatewayAction, { concurrency: 1 })

export const testEgressGatewayAction = async (requestedId: string) =>
  runSafeAction(
    () => {
      const { id } = parseActionInput(gatewayTarget, { id: requestedId })
      return runAuditedGatewayAction(
        {
          action: 'test',
          feature: true,
          attemptedId: id,
          resource: test => ({ id, details: { exitIp: test.exitIp, country: test.country } })
        },
        () => orchestratorEgressGatewaysClient.test(id)
      )
    },
    { fallbackMessage: 'Could not test the egress gateway.', logLabel: 'testEgressGatewayAction failed' }
  )

export const testEgressGatewaysAction = async (gatewayIds: string[]) => runBulk(gatewayIds, testEgressGatewayAction)

/** Only what the attach dialog shows; the response schema keeps the orchestrator's other fields. */
const attachPlanForDialog = (plan: EgressGatewayAttachPlan): EgressGatewayAttachPlan => ({
  containerName: plan.containerName,
  containerFound: plan.containerFound,
  dependents: plan.dependents.map(({ id, name, running }) => ({ id, name, running })),
  egressNetworkName: plan.egressNetworkName,
  networkProblem: plan.networkProblem
})

export const getEgressGatewayAttachPlanAction = async (requestedId: string) =>
  runSafeAction(
    async () => {
      const { id } = parseActionInput(gatewayTarget, { id: requestedId })
      await requireAdmin()
      await requireFeature(egressGatewaysFeature)
      const plan = await orchestratorEgressGatewaysClient.attachPlan(id).catch((error: unknown) => {
        throw explainedGatewayFailure(error)
      })
      return attachPlanForDialog(plan)
    },
    {
      fallbackMessage: 'Could not check the VPN container.',
      logLabel: 'getEgressGatewayAttachPlanAction failed'
    }
  )

/**
 * A refusal that only a restart of the VPN container can get past, as an outcome the dialog offers to act on.
 * The dialog words the reason itself, so the refusal's message, which can quote Docker, stays on the server.
 */
const restartNeeded = (error: unknown): EgressGatewayAttachOutcome | null =>
  error instanceof OrchestratorRequestError && error.details?.restartNeeded ? { status: 'restart-needed' } : null

const runAttach = async (
  action: 'attach' | 'rebuild',
  id: string,
  details: Record<string, unknown>,
  operation: () => ReturnType<typeof orchestratorEgressGatewaysClient.attach>
): Promise<EgressGatewayAttachOutcome> => {
  let refusal: EgressGatewayAttachOutcome | null = null
  const result = await runAuditedGatewayAction(
    {
      action,
      feature: true,
      attemptedId: id,
      resource: (attach: Awaited<ReturnType<typeof operation>> | null) => ({
        id,
        label: attach?.gateway.name,
        details: attach
          ? {
              ...details,
              method: attach.method,
              restarted: attach.restarted,
              notRestarted: attach.notRestarted.map(({ name }) => name)
            }
          : { ...details, succeeded: false, failure: 'restart_needed' }
      })
    },
    () =>
      operation().catch((error: unknown) => {
        refusal = restartNeeded(error)
        if (refusal) return null
        throw error
      })
  )
  if (refusal) return refusal
  if (!result) throw new PublicActionError('Could not attach the VPN container.', { code: 'internal', status: 500 })
  return { status: 'done', result }
}

/**
 * Attaches the egress network to the gateway's VPN container: by default by adjusting its tunnel routes for a
 * moment, with `restart` by restarting it and every container that shares its network.
 */
export const attachEgressGatewayAction = async (requestedId: string, request: AttachEgressGatewayInput = {}) =>
  runSafeAction(
    () => {
      const { id, ...input } = parseActionInput(attachInput, { ...request, id: requestedId })
      return runAttach('attach', id, input, () => orchestratorEgressGatewaysClient.attach(id, input))
    },
    { fallbackMessage: 'Could not attach the VPN container.', logLabel: 'attachEgressGatewayAction failed' }
  )

/** Re-creates the gateway's adapter and a broken egress network and attaches the VPN container again. */
export const rebuildEgressGatewayAction = async (requestedId: string, request: RebuildEgressGatewayInput = {}) =>
  runSafeAction(
    () => {
      const { id, ...input } = parseActionInput(rebuildInput, { ...request, id: requestedId })
      return runAttach('rebuild', id, input, () => orchestratorEgressGatewaysClient.rebuild(id, input))
    },
    { fallbackMessage: 'Could not rebuild the egress gateway.', logLabel: 'rebuildEgressGatewayAction failed' }
  )

/** Never restarts a VPN container: a gateway that needs it answers `restart-needed`. */
export const rebuildEgressGatewaysAction = async (gatewayIds: string[]) =>
  runBulk(gatewayIds, gatewayId => rebuildEgressGatewayAction(gatewayId), { concurrency: 1 })
