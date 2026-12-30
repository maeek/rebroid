import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { getCustomDisplayConfig } from '../components/device-form/display-values'
import {
  appNameFromApk,
  buildCreateApplicationInput,
  fieldsAffectedBy,
  getInitialCreateAppFormValues,
  validateCreateAppDraft
} from './create-app-form-model'
import type { CreateAppFormValues } from './create-app-form.types'
import type { UploadedApk } from '@/shared/contracts/application'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'applications.create.validation' })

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
  it('infers application names from APK metadata or filenames', () => {
    expect(appNameFromApk('ignored.apk', { displayName: '  Calendar  ' })).toBe('Calendar')
    expect(appNameFromApk('my_app-release.apk')).toBe('my app release')
  })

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

  it('drops the errors that a change makes out of date', () => {
    expect(fieldsAffectedBy({ name: 'Calendar' })).toEqual(['name'])
    expect(fieldsAffectedBy({ redroidCustomDisplayDpi: '320' })).toEqual(['redroidCustomDisplayDpi', 'containerArgs'])
    expect(fieldsAffectedBy({ redroidDisplayProfileId: 'custom' })).toEqual([
      'redroidDisplayProfileId',
      'containerArgs'
    ])
    // Another image has its own display, so the custom size no longer applies.
    expect(fieldsAffectedBy({ containerImage: 'redroid/redroid:14.0.0' })).toEqual([
      'containerImage',
      'redroidCustomDisplayWidth',
      'redroidCustomDisplayHeight',
      'redroidCustomDisplayDpi',
      'containerArgs'
    ])
  })

  it('identifies each invalid name and custom display field', () => {
    const draft = values({ name: ' A ', redroidDisplayProfileId: 'custom', redroidCustomDisplayWidth: '0' })
    expect(validateCreateAppDraft(t, draft, true)).toEqual({
      name: ['Enter a name with at least 2 characters.'],
      redroidCustomDisplayWidth: ['Enter a whole number greater than zero.']
    })
    expect(validateCreateAppDraft(t, { ...draft, name: 'App' }, false)).toEqual({})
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

  it('omits gated fields when permissions are missing', () => {
    const input = buildCreateApplicationInput({
      canChangeBaseImage: false,
      canChangeContainerArgs: false,
      canChangeResources: false,
      canChangeSessionLimit: false,
      canConfigureEgress: false,
      canUseInternet: false,
      customDisplayConfig: undefined,
      isRedroidRuntime: false,
      trimmedName: 'App',
      uploadedApk: null,
      values: values({
        containerImage: 'custom/image',
        customContainerArgs: '--foo',
        cpuLimitCpus: '2',
        memoryLimitMb: '512'
      })
    })

    expect(input).toEqual({ name: 'App', uploadedApkId: undefined })
  })

  it('sends the chosen egress gateway only when the person may use gateways', () => {
    const create = (canUseEgressGateways: boolean, egressGatewayId: string | null) =>
      buildCreateApplicationInput({
        canChangeBaseImage: false,
        canChangeContainerArgs: false,
        canChangeResources: false,
        canChangeSessionLimit: false,
        canConfigureEgress: false,
        canUseInternet: false,
        canUseEgressGateways,
        customDisplayConfig: undefined,
        isRedroidRuntime: false,
        trimmedName: 'App',
        uploadedApk: null,
        values: values({ egressGatewayId })
      })

    expect(create(true, 'gw-se')).toEqual({ name: 'App', uploadedApkId: undefined, egressGatewayId: 'gw-se' })
    expect(create(true, null)).not.toHaveProperty('egressGatewayId')
    expect(create(false, 'gw-se')).not.toHaveProperty('egressGatewayId')
  })
})
