import { runFailureOf, runFailures, type RunFailureReason } from '@rebroid/core/automation/run-failures'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '../request'

type Failure = NonNullable<ReturnType<typeof runFailureOf>>

const away: ReadonlySet<RunFailureReason> = new Set(['hostAway', 'containerEngineAway'])
const lostVirtualMachine: ReadonlySet<RunFailureReason> = new Set(['virtualMachineLost', 'hostRemoved'])

/** Codes that say no more than the status does. Any other one has words of its own, also in the public API. */
const plainCodes: ReadonlySet<string | undefined> = new Set([undefined, 'conflict', 'not_found', 'validation'])

const codeOf = ({ reason }: Failure, status: number) => {
  if (away.has(reason)) return 'upstream_unavailable'
  if (status === 404) return 'not_found'
  return status === 400 ? 'validation' : 'conflict'
}

const refusal = (message: string, status: number, failure: Failure) =>
  new PublicActionError(message, {
    code: codeOf(failure, status),
    status,
    messageKey: 'sharedUi.runFailure.reason',
    messageValues: failure
  })

/** Words a refused "Run now" as the list words a skipped tick. The machine is the one that the schedule already has. */
export const runNowError = (error: unknown) => {
  const failure = error instanceof OrchestratorRequestError && runFailureOf(error.message)
  return failure ? refusal(error.message, error.status, failure) : error
}

/**
 * Says why the machine that a request names was refused, whatever asked for it. A virtual machine that is gone, that
 * belongs to somebody else or whose host is unknown gets one answer, so that it tells nothing about machines the
 * account cannot see.
 */
export const machineRefusalError = (error: unknown) => {
  if (!(error instanceof OrchestratorRequestError) || !plainCodes.has(error.details?.code)) return error
  const failure = runFailureOf(error.message)
  if (!failure) return error
  return error.status === 404 && lostVirtualMachine.has(failure.reason)
    ? refusal('Virtual machine not found.', 404, { reason: 'virtualMachineLost', value: 0 })
    : refusal(error.message, error.status, failure)
}

/** The name that somebody picked belongs to no container, or to another one by now. */
export const pickedContainerError = (reason: 'containerLost' | 'containerReplaced') =>
  refusal(runFailures[reason], reason === 'containerLost' ? 404 : 409, { reason, value: 0 })

/** The containers of a host could not be read. Without a reason its engine, or the agent in front of it, is away. */
export const unreadContainersError = (message: string = runFailures.containerEngineAway) =>
  refusal(message, 409, runFailureOf(message) ?? { reason: 'containerEngineAway', value: 0 })
