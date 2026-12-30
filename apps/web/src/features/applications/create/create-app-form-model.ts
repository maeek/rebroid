import {
  applyRedroidDisplayContainerArgs,
  defaultRedroidDisplayProfileId,
  type RuntimeImageKind
} from '@rebroid/core/android/redroid-runtime'
import {
  customDisplayFields,
  getCustomDisplayConfig,
  parseCustomDisplayValue
} from '../components/device-form/display-values'
import { readRuntimeNumber } from '../model/app-runtime-settings'
import type { CreateAppFormValues } from './create-app-form.types'
import type { CreateApplicationActionInput, UploadedApk } from '@/shared/contracts/application'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import type { useTranslations } from 'next-intl'

export const getInitialCreateAppFormValues = (settings: OrchestratorUiSettings): CreateAppFormValues => ({
  name: '',
  containerImage: settings.defaultContainerImage,
  inactivityTimeoutSeconds: String(settings.defaultInactivityTimeoutSeconds),
  memoryLimitMb: '',
  cpuLimitCpus: '',
  customContainerArgs: '',
  redroidDisplayProfileId: defaultRedroidDisplayProfileId,
  redroidCustomDisplayWidth: '1080',
  redroidCustomDisplayHeight: '2340',
  redroidCustomDisplayDpi: '440',
  redroidExtraArgs: '',
  networkPolicyEnabled: true,
  networkPolicyAllowInternet: false,
  networkPolicyAllowCidrs: [],
  egressGatewayId: null
})

export const appNameFromApk = (fileName: string, uploaded?: Pick<UploadedApk, 'displayName'> | null) =>
  uploaded?.displayName?.trim() ||
  fileName
    .replace(/\.apk$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const customDisplayFieldNames = customDisplayFields.map(([, field]) => field)
const containerArgsSources: readonly (keyof CreateAppFormValues)[] = [
  'redroidDisplayProfileId',
  'redroidExtraArgs',
  ...customDisplayFieldNames,
  'customContainerArgs',
  'containerImage'
]

/** The fields whose errors a change makes out of date: those it sets, and those that the server derives from them. */
export const fieldsAffectedBy = (patch: Partial<CreateAppFormValues>): string[] => {
  const leavesCustomDisplay = patch.redroidDisplayProfileId && patch.redroidDisplayProfileId !== 'custom'
  return [
    ...Object.keys(patch),
    ...(leavesCustomDisplay || patch.containerImage !== undefined ? customDisplayFieldNames : []),
    ...(containerArgsSources.some(field => patch[field] !== undefined) ? ['containerArgs'] : [])
  ]
}

export type CreateAppValidationTranslator = ReturnType<typeof useTranslations<'applications.create.validation'>>

export const validateCreateAppDraft = (
  t: CreateAppValidationTranslator,
  values: CreateAppFormValues,
  usesRedroidDisplay: boolean
) => {
  const errors: Record<string, string[]> = {}
  if (values.name.trim().length < 2) errors.name = [t('nameTooShort')]
  if (usesRedroidDisplay && values.redroidDisplayProfileId === 'custom') {
    for (const [, field] of customDisplayFields) {
      if (parseCustomDisplayValue(values[field]) === null) {
        errors[field] = [t('positiveWholeNumber')]
      }
    }
  }
  return errors
}

export const buildCreateApplicationInput = ({
  canChangeBaseImage,
  canChangeContainerArgs,
  canChangeResources,
  canChangeSessionLimit,
  canConfigureEgress,
  canUseInternet,
  canUseEgressGateways = false,
  customDisplayConfig,
  isRedroidRuntime,
  runtimeKind,
  trimmedName,
  uploadedApk,
  values
}: {
  canChangeBaseImage: boolean
  canChangeContainerArgs: boolean
  canChangeResources: boolean
  canChangeSessionLimit: boolean
  canConfigureEgress: boolean
  canUseInternet: boolean
  /** The Egress gateways feature is on and the account may configure and use them. */
  canUseEgressGateways?: boolean
  customDisplayConfig: ReturnType<typeof getCustomDisplayConfig> | undefined
  isRedroidRuntime: boolean
  runtimeKind?: RuntimeImageKind
  trimmedName: string
  uploadedApk: UploadedApk | null
  values: CreateAppFormValues
}): CreateApplicationActionInput => ({
  name: trimmedName,
  containerImage: canChangeBaseImage ? values.containerImage.trim() || undefined : undefined,
  inactivityTimeoutSeconds: canChangeSessionLimit
    ? (readRuntimeNumber(values.inactivityTimeoutSeconds) ?? undefined)
    : undefined,
  memoryLimitMb: canChangeResources ? (readRuntimeNumber(values.memoryLimitMb) ?? undefined) : undefined,
  cpuLimitCpus: canChangeResources ? (readRuntimeNumber(values.cpuLimitCpus) ?? undefined) : undefined,
  containerArgs: canChangeContainerArgs
    ? (isRedroidRuntime
        ? applyRedroidDisplayContainerArgs(
            values.containerImage,
            values.redroidDisplayProfileId,
            values.redroidExtraArgs,
            customDisplayConfig ?? undefined,
            runtimeKind
          )
        : values.customContainerArgs.trim()) || undefined
    : undefined,
  uploadedApkId: uploadedApk?.id,
  ...(canConfigureEgress
    ? {
        networkPolicyEnabled: canUseInternet ? values.networkPolicyEnabled : true,
        networkPolicyAllowInternet: canUseInternet && values.networkPolicyEnabled && values.networkPolicyAllowInternet,
        networkPolicyAllowCidrs: values.networkPolicyAllowCidrs
      }
    : {}),
  // Direct is the default, so only a chosen gateway is sent.
  ...(canUseEgressGateways && values.egressGatewayId ? { egressGatewayId: values.egressGatewayId } : {})
})
