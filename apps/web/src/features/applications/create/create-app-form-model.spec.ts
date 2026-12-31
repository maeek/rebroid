import { describe, expect, it } from 'vitest'
import { getCustomDisplayConfig } from '../components/device-form/display-values'
import { buildCreateApplicationInput, getInitialCreateAppFormValues } from './create-app-form-model'
import type { CreateAppFormValues } from './create-app-form.types'
import type { UploadedApk } from '@/shared/contracts/application'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

const settings = {
  defaultContainerImage: 'redroid/redroid:13.0.0',
  defaultInactivityTimeoutSeconds: 120,
  maxApkUploadSizeMb: 256
} as unknown as OrchestratorUiSettings

const values = (overrides: Partial<CreateAppFormValues> = {}): CreateAppFormValues => ({
  ...getInitialCreateAppFormValues(settings),
  ...overrides
})

describe('create app form model', () => {
  it('parses only complete positive integer custom display values', () => {
    expect(
      getCustomDisplayConfig(
        values({
          redroidCustomDisplayWidth: '1080',
          redroidCustomDisplayHeight: '2340',
          redroidCustomDisplayDpi: '440'
        })
      )
    ).toEqual({ width: 1080, height: 2340, dpi: 440 })
    expect(getCustomDisplayConfig(values({ redroidCustomDisplayWidth: '0' }))).toBeNull()
    expect(getCustomDisplayConfig(values({ redroidCustomDisplayDpi: '440.5' }))).toBeNull()
  })

  it('builds create input according to permission gates', () => {
    const input = buildCreateApplicationInput({
      canChangeBaseImage: true,
      canChangeContainerArgs: true,
      canChangeResources: true,
      canChangeSessionLimit: true,
      canConfigureEgress: true,
      canUseInternet: false,
      customDisplayConfig: undefined,
      isRedroidRuntime: false,
      trimmedName: 'App',
      uploadedApk: { id: 'apk-1' } as UploadedApk,
      values: values({
        containerImage: ' custom/image ',
        customContainerArgs: ' --foo bar ',
        cpuLimitCpus: '2',
        inactivityTimeoutSeconds: '0',
        memoryLimitMb: '512',
        networkPolicyEnabled: false,
        networkPolicyAllowCidrs: ['0.0.0.0/0']
      })
    })

    expect(input).toMatchObject({
      name: 'App',
      containerImage: 'custom/image',
      containerArgs: '--foo bar',
      cpuLimitCpus: 2,
      inactivityTimeoutSeconds: 0,
      memoryLimitMb: 512,
      networkPolicyEnabled: true,
      networkPolicyAllowCidrs: ['0.0.0.0/0'],
      uploadedApkId: 'apk-1'
    })
  })
})
