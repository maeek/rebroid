import { describe, expect, it } from 'vitest'
import { keepRunningSeconds } from '@/shared/model/settings/idle-timeout'
import { androidVersionOf, finishRequest, idleTimeouts, initialSettingsDraft, isSameClock } from './settings-draft'
import type { SetupSettingsFacts } from '@/shared/contracts/first-setup'

const facts: SetupSettingsFacts = {
  setup: { status: 'pending', revision: 3, completedAt: null, completedBy: null, options: [] },
  android: {
    graphics: [],
    renderDevice: null,
    inactivityTimeoutSeconds: 900,
    image: 'redroid/redroid:16.0.0-latest',
    phonesSupported: false
  },
  checks: { releases: true, images: false },
  timeZone: 'UTC'
}

describe('finishRequest', () => {
  it('starts from what is saved now', () => {
    expect(finishRequest(initialSettingsDraft(facts), ['android', 'docker', 'container-workspaces'], facts)).toEqual({
      revision: 3,
      selection: ['android', 'docker', 'container-workspaces'],
      android: { renderDevice: null, inactivityTimeoutSeconds: 900, downloadImage: true, connectPhones: false },
      containers: { images: ['firefox', 'desktop'] },
      checks: { releases: true, images: false }
    })
  })

  it('leaves out what belongs to a feature that was not chosen', () => {
    expect(finishRequest(initialSettingsDraft(facts), ['virtual-machines'], facts)).toEqual({
      revision: 3,
      selection: ['virtual-machines'],
      checks: { releases: true }
    })
  })

  it('never turns on phones that this deployment cannot reach', () => {
    const draft = { ...initialSettingsDraft(facts), connectPhones: true }
    expect(finishRequest(draft, ['android'], facts).android?.connectPhones).toBe(false)
  })
})

it('offers a saved time that is not one of the usual ones, in its place', () => {
  expect(idleTimeouts(900)).toEqual([900, 3_600, 28_800, keepRunningSeconds])
  expect(idleTimeouts(1_800)).toEqual([900, 1_800, 3_600, 28_800, keepRunningSeconds])
})

it('reads the version only from the name of an official image', () => {
  expect(androidVersionOf(facts.android.image)).toBe('16')
  expect(androidVersionOf('registry.example/redroid:16.0.0-gapps')).toBeNull()
})

it('compares the clocks of two zones and not their names', () => {
  expect(isSameClock('Europe/Warsaw', 'Europe/Berlin')).toBe(true)
  expect(isSameClock('Europe/London', 'UTC')).toBe(false)
  expect(isSameClock('Not/AZone', 'UTC')).toBe(true)
})
