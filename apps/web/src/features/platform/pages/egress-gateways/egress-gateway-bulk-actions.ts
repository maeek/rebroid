import type { EgressGatewayTranslator } from './egress-gateway-translator'
import type { EgressGateway } from '@/shared/contracts/egress-gateways'

/** States the orchestrator refuses to test; their reason already says what to do instead. */
const untestableStates = new Set<EgressGateway['state']>(['container-stopped', 'setup-required', 'failed'])

export const canTestGateway = (gateway: EgressGateway) => !untestableStates.has(gateway.state)

/** The orchestrator refuses to delete a gateway while devices use it. */
export const canDeleteGateway = (gateway: EgressGateway) => gateway.deviceCount === 0

export type EgressGatewayBulkConfirmation = {
  kind: 'delete' | 'rebuild'
  gateways: EgressGateway[]
  /** Selected gateways the action leaves alone, said in the confirmation. */
  skipped: number
}

export const bulkConfirmationText = (
  t: EgressGatewayTranslator,
  { kind, gateways, skipped }: EgressGatewayBulkConfirmation
) => {
  const count = gateways.length
  const name = gateways[0]?.name ?? ''
  if (kind === 'delete')
    return {
      title: t('bulk.deleteTitle', { count, name }),
      description:
        skipped > 0
          ? `${t('bulk.deleteDescription')} ${t('bulk.deleteSkipped', { count: skipped })}`
          : t('bulk.deleteDescription'),
      confirmLabel: t('bulk.deleteConfirm', { count }),
      pendingLabel: t('bulk.deleting'),
      listLabel: t('bulk.deleteList')
    }
  return {
    title: t('bulk.rebuildTitle', { count, name }),
    description: t('bulk.rebuildDescription'),
    confirmLabel: t('bulk.rebuildConfirm', { count }),
    pendingLabel: t('bulk.rebuilding'),
    listLabel: t('bulk.rebuildList')
  }
}

/** Why bulk Test leaves some selected gateways out, for the action's tooltip. */
export const skippedTestTitle = (t: EgressGatewayTranslator, skipped: number) =>
  skipped > 0 ? t('bulk.testSkipped', { count: skipped }) : undefined

/** Why bulk Delete leaves some selected gateways out, for the action's tooltip. */
export const skippedDeleteTitle = (t: EgressGatewayTranslator, skipped: number) =>
  skipped > 0 ? t('bulk.deleteSkippedTitle', { count: skipped }) : undefined
