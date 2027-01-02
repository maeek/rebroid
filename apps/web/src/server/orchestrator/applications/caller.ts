import { deviceCallerHeaders as names } from '@rebroid/core/access/headers'
import { runtimeQuotaHeaderValues } from '@rebroid/core/machines/runtime-quota'
import 'server-only'
import type { OperationActor } from '@/server/auth/operation-actor'

export type DeviceCaller = Pick<OperationActor, 'ownerUserId' | 'isPlatformAdmin' | 'groupIds'>
export type DeviceStarter = DeviceCaller & Pick<OperationActor, 'quotas'>

/** The account that acts on a device. Its groups decide whether it may run one. */
export const deviceCallerHeaders = ({ ownerUserId, isPlatformAdmin, groupIds }: DeviceCaller) => ({
  [names.user]: ownerUserId,
  [names.scope]: isPlatformAdmin ? 'all' : 'owner',
  ...(groupIds.length > 0 && { [names.groups]: groupIds.join(',') })
})

/** The same for a start, which also counts against the open-machine limit of the account. */
export const startHeaders = ({ quotas, ...caller }: DeviceStarter) => ({
  ...deviceCallerHeaders(caller),
  ...runtimeQuotaHeaderValues({ maxOpenApps: quotas.maxOpenApps })
})
