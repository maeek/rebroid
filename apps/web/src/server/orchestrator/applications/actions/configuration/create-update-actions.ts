'use server'

import { applyRedroidDefaultContainerArgs } from '@rebroid/core/android/redroid-runtime'
import { updateAndroidDeviceApkSchema } from '@rebroid/core/contracts/android-devices'
import { allowsBroadInternetAccess } from '@rebroid/core/firewall/policy'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { recordApplicationAudit } from '@/server/audit/application-event'
import { PublicActionError } from '@/server/errors/public-action-error'
import {
  unconfirmedAppCreationMessage,
  type CreateApplicationActionInput,
  type UpdateAndroidApplicationInput
} from '@/shared/contracts/application'
import { isApplicationId } from '@/shared/model/application-id'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { mayUseEgressGateways } from '@/shared/permissions/network'
import { hasPermission } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../../../current-user'
import { loadFeatureFlags } from '../../../features'
import { OrchestratorRequestError } from '../../../request'
import { revalidateApplicationDetail, revalidateApplicationList } from '../../../shared'
import { orchestratorAppCatalogClient } from '../../catalog-client'
import { orchestratorAppLifecycleClient } from '../../lifecycle-client'
import { getEnforcedResourceQuota } from '../../resource-quota'
import {
  applyCreateResourceQuotas,
  enforceResourceQuotas,
  enforceSessionQuota,
  sanitizeAndroidApplicationForUser
} from '../../safety'
import { requireApplicationPermissions, getAccessibleApplication } from '../common/action-helpers'
import { applicationTarget, createApplicationInput, updateApplicationInput } from '../common/action-input'
import { toCreateApplicationError, toUpdateApplicationError, validationMessages } from './create-application-error'

const settingsInputOptions = {
  message: 'Review the highlighted fields and try again.',
  fieldMessages: validationMessages
}
const apkUpdateInput = updateAndroidDeviceApkSchema.extend(applicationTarget.shape)

const assertCanChangeResources = (
  user: Awaited<ReturnType<typeof getCurrentUserContext>>,
  input: UpdateAndroidApplicationInput
) => {
  if (
    (input.memoryLimitMb !== undefined || input.cpuLimitCpus !== undefined) &&
    !hasPermission(user.permissions, 'applications:change-resources')
  ) {
    throw new PublicActionError('You do not have permission to change resource limits.', {
      code: 'forbidden',
      status: 403
    })
  }
}

const assertCanChangeSessionLimit = (
  user: Awaited<ReturnType<typeof getCurrentUserContext>>,
  input: UpdateAndroidApplicationInput
) => {
  if (
    input.inactivityTimeoutSeconds !== undefined &&
    !hasPermission(user.permissions, 'applications:change-session-limit')
  ) {
    throw new PublicActionError('You do not have permission to change session limits.', {
      code: 'forbidden',
      status: 403
    })
  }
}

const assertCanChangeContainerArgs = (
  user: Awaited<ReturnType<typeof getCurrentUserContext>>,
  input: UpdateAndroidApplicationInput
) => {
  if (input.containerArgs !== undefined && !hasPermission(user.permissions, 'applications:change-container-args')) {
    throw new PublicActionError('You do not have permission to change container arguments.', {
      code: 'forbidden',
      status: 403
    })
  }
}

const assertCanChangeContainerImage = (
  user: Awaited<ReturnType<typeof getCurrentUserContext>>,
  input: Pick<CreateApplicationActionInput, 'containerImage'>
) => {
  if (input.containerImage && !hasPermission(user.permissions, 'applications:change-base-image')) {
    throw new PublicActionError('You do not have permission to change the base image.', {
      code: 'forbidden',
      status: 403
    })
  }
}

const assertCanConfigureCreateNetworkPolicy = (
  user: Awaited<ReturnType<typeof getCurrentUserContext>>,
  input: CreateApplicationActionInput
) => {
  if (
    input.networkPolicyEnabled === undefined &&
    input.networkPolicyAllowInternet === undefined &&
    input.networkPolicyAllowCidrs === undefined
  ) {
    return
  }

  if (!hasPermission(user.permissions, 'applications:configure-egress')) {
    throw new PublicActionError('You do not have permission to configure network access.', {
      code: 'forbidden',
      status: 403
    })
  }

  if (
    (input.networkPolicyEnabled === false ||
      input.networkPolicyAllowInternet === true ||
      allowsBroadInternetAccess(input.networkPolicyAllowCidrs ?? [])) &&
    !hasPermission(user.permissions, 'applications:use-internet')
  ) {
    throw new PublicActionError('You do not have permission to allow broad internet access.', {
      code: 'forbidden',
      status: 403
    })
  }
}

/** A device created with a gateway is routed from its first start, so it needs the same access as a later change. */
const assertCanRouteCreatedDevice = (
  user: Awaited<ReturnType<typeof getCurrentUserContext>>,
  input: CreateApplicationActionInput,
  manifest: Awaited<ReturnType<typeof loadFeatureFlags>>
) => {
  if (!input.egressGatewayId) return
  if (!mayUseEgressGateways(user.permissions)) {
    throw new PublicActionError('You do not have permission to use egress gateways.', {
      code: 'forbidden',
      status: 403
    })
  }
  if (!isFeatureEffective(manifest, 'feature.egress-gateways')) {
    throw new PublicActionError('The Egress gateways feature is off.', { code: 'conflict', status: 409 })
  }
}

export const updateApplicationAction = async (applicationId: string, requested: UpdateAndroidApplicationInput) =>
  runSafeAction(
    async () => {
      const { id } = parseActionInput(applicationTarget, { id: applicationId })
      const input = parseActionInput(updateApplicationInput, requested, settingsInputOptions)
      const { user } = await getAccessibleApplication(id, {
        authorize(actor) {
          assertCanChangeResources(actor, input)
          assertCanChangeSessionLimit(actor, input)
          assertCanChangeContainerArgs(actor, input)
          assertCanChangeContainerImage(actor, input)
        }
      })
      const quotas = await getEnforcedResourceQuota(user.quotas)
      const update = { ...input }
      if (update.memoryLimitMb === null) update.memoryLimitMb = quotas.maxMemoryMb
      if (update.cpuLimitCpus === null) update.cpuLimitCpus = quotas.maxCpuCpus
      enforceResourceQuotas(update, quotas)
      enforceSessionQuota(input, quotas)
      const command = await orchestratorAppCatalogClient.updateApplication(id, update, user).catch((error: unknown) => {
        throw toUpdateApplicationError(error)
      })
      recordApplicationAudit(
        user.ownerUserId,
        'application.update',
        { id, name: command.name },
        { fields: Object.keys(input) }
      )
      revalidateApplicationDetail(id)
      revalidateApplicationList()
      const app = await orchestratorAppCatalogClient.getApplication(id)
      return sanitizeAndroidApplicationForUser(app, user)
    },
    { fallbackMessage: 'Could not save the app settings.' }
  )

// The former action returned a bare app. Use a distinct action name for the operation result.
export const submitCreateApplicationAction = async (requested: CreateApplicationActionInput) =>
  runSafeAction(
    async requestId => {
      const input = parseActionInput(createApplicationInput, requested, settingsInputOptions)
      const user = await getCurrentUserContext()
      if (!hasPermission(user.permissions, 'applications:create')) {
        throw new PublicActionError('You do not have permission to create applications.', {
          code: 'forbidden',
          status: 403
        })
      }
      assertCanChangeContainerImage(user, input)
      assertCanChangeResources(user, input)
      assertCanChangeSessionLimit(user, input)
      assertCanChangeContainerArgs(user, input)
      assertCanConfigureCreateNetworkPolicy(user, input)
      const manifest = await loadFeatureFlags()
      assertCanRouteCreatedDevice(user, input, manifest)
      const firewall = manifest?.features.find(feature => feature.key === 'feature.firewall')
      const useUnrestrictedDefault =
        input.networkPolicyEnabled === undefined &&
        input.networkPolicyAllowInternet === undefined &&
        input.networkPolicyAllowCidrs === undefined &&
        firewall !== undefined &&
        (!firewall.enabled || !firewall.supported)
      if (useUnrestrictedDefault && !hasPermission(user.permissions, 'applications:use-internet')) {
        throw new PublicActionError(
          'Creating an app while Firewall is unavailable requires unrestricted internet access permission.',
          {
            code: 'forbidden',
            status: 403
          }
        )
      }
      const quotas = await getEnforcedResourceQuota(user.quotas, manifest)
      enforceResourceQuotas(input, quotas)
      enforceSessionQuota(input, quotas)
      const containerImage = input.containerImage?.trim()
      const command = await orchestratorAppCatalogClient
        .createApplication(
          {
            ...applyCreateResourceQuotas(input, quotas),
            ...(useUnrestrictedDefault ? { networkPolicyEnabled: false } : {}),
            ownerUserId: user.ownerUserId,
            containerArgs: containerImage
              ? applyRedroidDefaultContainerArgs(containerImage, input.containerArgs ?? '') || undefined
              : input.containerArgs
          },
          requestId,
          user.quotas.maxOpenApps,
          user
        )
        .catch((error: unknown) => {
          throw toCreateApplicationError(error)
        })
      if (!isApplicationId(command?.id)) {
        throw new PublicActionError(unconfirmedAppCreationMessage, { code: 'upstream_error', status: 502 })
      }
      recordApplicationAudit(user.ownerUserId, 'application.create', command)
      revalidateApplicationList()
      return { id: command.id }
    },
    {
      fallbackMessage:
        `Check ${inventoryLabels.managed} before retrying. ` +
        'If the item is missing and this keeps happening, share the request ID with a platform administrator.',
      logLabel: 'submitCreateApplicationAction failed'
    }
  )

export const updateApkAction = async (applicationId: string, apkId: string) =>
  runSafeAction(async () => {
    const { id, uploadedApkId } = parseActionInput(
      apkUpdateInput,
      { id: applicationId, uploadedApkId: apkId },
      { fieldMessages: validationMessages }
    )
    const { user } = await getAccessibleApplication(
      id,
      requireApplicationPermissions('You do not have permission to update APKs.', 'applications:update-apk')
    )
    const command = await orchestratorAppLifecycleClient.updateApk(id, uploadedApkId).catch((error: unknown) => {
      if (error instanceof OrchestratorRequestError && error.details?.code === 'apk_blocked') {
        throw new PublicActionError('This APK was blocked by an administrator.', { code: 'conflict', status: 409 })
      }
      throw error
    })
    recordApplicationAudit(user.ownerUserId, 'application.apk.update', { id, name: command.name }, { uploadedApkId })
    revalidateApplicationDetail(id)
    const app = await orchestratorAppCatalogClient.getApplication(id)
    return sanitizeAndroidApplicationForUser(app, user)
  })
