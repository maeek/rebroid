import { describe, expect, it } from 'vitest'
import { deviceStops } from './follows'
import { managementSteps } from './management-steps'
import { outputsOfResult } from './step-outputs'

describe('what a step answers with', () => {
  it('names the schedule or the shortcut that it made, and not their machine', () => {
    const target = { kind: 'virtual-machine', hostId: 'lab', uuid: 'a0000000-0000-4000-8000-000000000001' }
    for (const uses of ['rebroid.schedule.create', 'rebroid.shortcut.create']) {
      const step = managementSteps.get(uses)!
      const { created, outputs } = outputsOfResult(step.action, step.createdKind, { id: 'made', name: 'N', target }, {})
      expect(created).toEqual({ id: 'made' })
      expect(outputs).toMatchObject({ [step.facts.creates!.output]: { id: 'made' }, machine: target })
    }
  })

  // A device is stored as stopped when the stop begins, and refuses a start or a deletion until it is over.
  it('waits until a device has stopped', () => {
    const state = (currentStatus: string, lifecycleStage: string) =>
      deviceStops.state({ status: { currentStatus, lifecycleStage } })
    expect(state('stopped', 'stopping')).toEqual({ done: false })
    expect(state('stopped', 'stopped')).toEqual({ done: true })
    expect(state('error', 'error')).toMatchObject({ failed: expect.any(String) })
    expect(state('running', 'ready')).toMatchObject({ failed: expect.any(String) })
  })
})
