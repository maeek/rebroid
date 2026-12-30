import { describe, expect, it } from 'vitest'
import { backupParts } from './backup-parts'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'

const partsWith = (...on: FeatureFlagKey[]) => backupParts(key => on.includes(key))

describe('backupParts', () => {
  it('names only what every backup holds while no feature is on', () => {
    expect(partsWith()).toEqual({
      holds: ['accounts', 'groups', 'apiTokens', 'settings'],
      keys: ['twoFactor', 'alertAddresses'],
      leavesOut: [],
      featuresOff: true
    })
  })

  it('adds the parts of each feature that is on, in the order of the features', () => {
    const parts = partsWith('feature.container-workspaces', 'feature.docker', 'feature.android')
    expect(parts.holds.slice(4)).toEqual(['dockerSchedules', 'androidDevices', 'containerTemplates', 'containers'])
    expect(parts.leavesOut).toEqual(['docker', 'deviceData', 'containerFiles'])
  })

  it('names a key once when several features use it', () => {
    const { keys } = partsWith('feature.docker', 'feature.virtual-machines', 'feature.remote-desktops')
    expect(keys.filter(key => key === 'hostAgents')).toHaveLength(1)
    expect(keys.filter(key => key === 'savedSignIns')).toHaveLength(1)
  })

  it('says nothing about features that are off once every one with something to keep is on', () => {
    expect(backupParts(() => true).featuresOff).toBe(false)
    // A feature with nothing in a backup does not count.
    expect(backupParts(key => key !== 'feature.ocr').featuresOff).toBe(false)
  })
})
