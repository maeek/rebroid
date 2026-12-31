import { deviceBusy, runFailures, virtualMachineNotFound } from '@rebroid/core/automation/run-failures'
import { describe, expect, it, vi } from 'vitest'
import { OrchestratorRequestError } from '../request'
import { machineRefusalError, pickedContainerError, runNowError } from './run-refusal'

vi.mock('server-only', () => ({}))

const refused = (message: string, status: number, code?: string) =>
  new OrchestratorRequestError(message, status, 'request', { code })
const messageKey = 'sharedUi.runFailure.reason'

describe('a refused machine', () => {
  it.each([
    [runFailures.hostAway, 409, 'upstream_unavailable', 'hostAway'],
    [runFailures.containerEngineAway, 409, 'upstream_unavailable', 'containerEngineAway'],
    [runFailures.containerProtected, 409, 'conflict', 'containerProtected'],
    [runFailures.containerWorkspaceLost, 404, 'not_found', 'containerWorkspaceLost'],
    [deviceBusy('phone'), 409, 'conflict', 'deviceBusy'],
    ['This workflow is for Android and cannot run on a virtual machine.', 400, 'validation', 'wrongType']
  ])('is worded alike for every kind of machine: %s', (message, status, code, reason) => {
    const expected = { message, status, code, messageKey, messageValues: { reason, value: 0 } }
    expect(machineRefusalError(refused(message, status, 'conflict'))).toMatchObject(expected)
    expect(runNowError(refused(message, status, 'conflict'))).toMatchObject(expected)
  })

  it('tells nothing about a virtual machine that the account cannot see', () => {
    const answers = [virtualMachineNotFound, runFailures.virtualMachineLost, runFailures.hostRemoved].map(message => {
      const { message: text, messageValues } = machineRefusalError(refused(message, 404, 'not_found')) as ReturnType<
        typeof pickedContainerError
      >
      return { text, messageValues }
    })
    expect(new Set(answers.map(answer => JSON.stringify(answer))).size).toBe(1)
    // A schedule already names its machine, so its owner may read which of these it is.
    expect(runNowError(refused(runFailures.hostRemoved, 404))).toMatchObject({
      messageValues: { reason: 'hostRemoved' }
    })
  })
})
