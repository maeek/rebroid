import { describe, expect, it } from 'vitest'
import { buildAppManageUpdateInput, getModifiedAppSettings } from './use-app-manage-draft'

const saved = {
  name: 'Demo',
  containerImage: 'redroid/redroid:14.0.0-latest',
  customContainerArgs: '',
  inactivityTimeoutSeconds: '60',
  memoryLimitMb: '2048',
  cpuLimitCpus: ''
}
const access = {
  canChangeBaseImage: false,
  canChangeContainerArgs: false,
  canChangeResources: true,
  canChangeSessionLimit: false
}

describe('app manage draft helpers', () => {
  it('builds update input using permission gates', () => {
    const draft = {
      ...saved,
      name: 'Renamed',
      customContainerArgs: '--foo',
      cpuLimitCpus: '2',
      inactivityTimeoutSeconds: '300'
    }
    expect(buildAppManageUpdateInput(draft, getModifiedAppSettings(draft, saved, access))).toEqual({
      name: 'Renamed',
      cpuLimitCpus: 2
    })
  })

  it('clears saved limits while omitting fields that already use the default', () => {
    const draft = { ...saved, memoryLimitMb: '' }
    expect(buildAppManageUpdateInput(draft, getModifiedAppSettings(draft, saved, access))).toEqual({
      memoryLimitMb: null
    })
    expect(
      buildAppManageUpdateInput(draft, getModifiedAppSettings(draft, saved, { ...access, canChangeResources: false }))
    ).toEqual({})
  })
})
