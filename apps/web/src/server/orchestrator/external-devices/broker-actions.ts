'use server'

import { isExternalAdbTcpEndpoint, maxExternalAdbTcpEndpoints } from '@rebroid/core/android/android-device'
import {
  forgetExternalDeviceTrustsSchema,
  updateExternalDeviceTrustPolicySchema,
  updateExternalTcpPolicySchema
} from '@rebroid/core/contracts/external-devices'
import { runSafeAction } from '@/server/actions/safe-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordApplicationAudit } from '@/server/audit/application-event'
import { recordAuditEvent } from '@/server/audit/events'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '../request'
import { externalDeviceClient } from './client'
import type { ExternalTcpPolicy } from '@/shared/contracts/external-device'

export const readExternalBrokerAvailabilityAction = async () => {
  await requireActingAdmin()
  return externalDeviceClient.availability()
}

/** The saved allowlist and its revision, read again after a save lost to a newer revision. */
export const readExternalTcpPolicyAction = async () =>
  runSafeAction(
    async () => {
      const admin = await requireActingAdmin('api')
      return externalDeviceClient.tcpPolicy(admin.id)
    },
    { fallbackMessage: 'Could not read allowed TCP endpoints.', logLabel: 'External ADB TCP policy read' }
  )

export const updateExternalTcpPolicyAction = async (input: unknown) =>
  runSafeAction(
    async () => {
      const admin = await requireActingAdmin('api')
      const parsed = updateExternalTcpPolicySchema.safeParse(input)
      if (!parsed.success)
        throw new PublicActionError('Enter valid IPv4 CIDR ranges or individual endpoints.', {
          code: 'validation',
          status: 400
        })
      return saveTcpPolicy(parsed.data, admin)
    },
    { fallbackMessage: 'Could not save allowed TCP endpoints.', logLabel: 'External ADB TCP policy' }
  )

async function saveTcpPolicy(policy: ExternalTcpPolicy, admin: Awaited<ReturnType<typeof requireActingAdmin>>) {
  try {
    const saved = await externalDeviceClient.updateTcpPolicy(policy, admin.id)
    recordAuditEvent({
      actorUserId: admin.id,
      actorLabel: auditActorLabel(admin),
      category: 'settings',
      action: 'settings.external_adb.tcp_policy.update',
      resourceType: 'external_adb_policy',
      details: { revision: saved.revision, endpointCount: saved.endpoints.length }
    })
    return saved
  } catch (error) {
    if (error instanceof OrchestratorRequestError && error.status === 409) {
      throw new PublicActionError('The allowed endpoints changed. Try saving again.', {
        code: 'conflict',
        status: 409
      })
    }
    throw error
  }
}

export const updateExternalDeviceTrustPolicyAction = async (input: unknown) =>
  runSafeAction(
    async () => {
      const admin = await requireActingAdmin('api')
      const parsed = updateExternalDeviceTrustPolicySchema.safeParse(input)
      if (!parsed.success)
        throw new PublicActionError('Choose whether to allow remembered devices and for how long.', {
          code: 'validation',
          status: 400
        })
      const saved = await externalDeviceClient.updateTrustPolicy(parsed.data, admin.id)
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'settings',
        action: 'settings.external_adb.trust_policy.update',
        resourceType: 'external_adb_policy',
        details: { enabled: saved.enabled, days: saved.days }
      })
      return saved
    },
    { fallbackMessage: 'Could not save the remembered device policy.', logLabel: 'External device trust policy' }
  )

export const allowExternalDeviceAddressAction = async (endpoint: string) =>
  runSafeAction(
    async () => {
      const admin = await requireActingAdmin('api')
      if (typeof endpoint !== 'string' || !isExternalAdbTcpEndpoint(endpoint))
        throw new PublicActionError('Enter a valid device address and port.', { code: 'validation', status: 400 })
      const policy = await externalDeviceClient.tcpPolicy(admin.id)
      const network = endpoint.split(':')[0] + '/32'
      if (policy.endpoints.includes(network)) return
      if (policy.endpoints.length >= maxExternalAdbTcpEndpoints)
        throw new PublicActionError('The TCP allowlist is full. Remove an unused entry in External ADB.', {
          code: 'validation',
          status: 400
        })
      await saveTcpPolicy({ ...policy, endpoints: [...policy.endpoints, network] }, admin)
    },
    { fallbackMessage: 'Could not allow the device address.', logLabel: 'External ADB TCP approval' }
  )

/**
 * Forgets the remembered verification of devices of any account, as the device owner's own Forget does: each device
 * asks for verification again and loses workflow connections. Returns the IDs it forgot.
 */
export const forgetRememberedExternalDevicesAction = async (input: unknown) =>
  runSafeAction(
    async () => {
      const admin = await requireActingAdmin('api')
      const parsed = forgetExternalDeviceTrustsSchema.safeParse(input)
      if (!parsed.success)
        throw new PublicActionError('Select up to 500 remembered devices to forget.', {
          code: 'validation',
          status: 400
        })
      const forgotten = await externalDeviceClient.forgetRememberedDevices(parsed.data.ids, admin.id)
      for (const device of forgotten)
        recordApplicationAudit(admin.id, 'application.external.forget-trust', device, {
          ownerUserId: device.ownerUserId
        })
      return forgotten.map(device => device.id)
    },
    { fallbackMessage: 'Could not forget the remembered devices.', logLabel: 'External device remembered forget' }
  )
