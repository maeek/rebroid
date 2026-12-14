'use client'

import { useRef, useState } from 'react'
import { type ActionResult } from '@/shared/actions/action-result'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { canDeleteGateway, canTestGateway, type EgressGatewayBulkConfirmation } from './egress-gateway-bulk-actions'
import type { EgressGatewaysApi } from './egress-gateways-api'
import type { EgressGateway, EgressGatewayExitIpTest } from '@/shared/contracts/egress-gateways'

export type EgressGatewayBulkPending = 'delete' | 'rebuild' | 'test'

const noIds: ReadonlySet<string> = new Set()

/**
 * Test, Rebuild and Delete for the selected gateways, one summary toast each. Each includes only the gateways its
 * single-row action would allow; failed gateways stay selected.
 */
export const useEgressGatewayBulkActions = ({
  api,
  selected,
  available,
  deselect,
  onDeleted,
  onRebuilt,
  onTested
}: {
  api: Pick<EgressGatewaysApi, 'remove' | 'rebuild' | 'test'>
  selected: readonly EgressGateway[]
  /** Whether the host can route; Test and Rebuild need it. */
  available: boolean
  deselect: (ids: ReadonlySet<string>) => void
  onDeleted: (ids: ReadonlySet<string>) => void
  onRebuilt: (gateway: EgressGateway) => void
  onTested: (gateway: EgressGateway, test: EgressGatewayExitIpTest) => void
}) => {
  const [pending, setPending] = useState<EgressGatewayBulkPending | null>(null)
  const [testingIds, setTestingIds] = useState(noIds)
  const [confirmation, setConfirmation] = useState<EgressGatewayBulkConfirmation | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const pendingRef = useRef(false)

  const deletable = selected.filter(canDeleteGateway)
  const rebuildable = available ? [...selected] : []
  const testable = available ? selected.filter(canTestGateway) : []

  const run = async <T>(
    kind: EgressGatewayBulkPending,
    gateways: readonly EgressGateway[],
    perform: (gateway: EgressGateway) => Promise<ActionResult<T>>,
    titles: { successTitle: string; failureTitle: string }
  ) => {
    if (pendingRef.current || gateways.length === 0) return noIds
    pendingRef.current = true
    setPending(kind)
    try {
      const { succeededIds } = await runBulkAction(gateways, perform, titles)
      deselect(succeededIds)
      return succeededIds
    } finally {
      pendingRef.current = false
      setPending(null)
    }
  }

  const ask = (kind: EgressGatewayBulkConfirmation['kind'], gateways: EgressGateway[]) => {
    if (pendingRef.current || gateways.length === 0) return
    setConfirmation({ kind, gateways, skipped: selected.length - gateways.length })
    setConfirmOpen(true)
  }

  const deleteGateways = async (gateways: readonly EgressGateway[]) => {
    const deleted = await run('delete', gateways, gateway => api.remove(gateway.id), {
      successTitle: 'Selected gateways deleted',
      failureTitle: 'Some gateways could not be deleted'
    })
    if (deleted.size) onDeleted(deleted)
  }

  /** Never restarts a VPN container: a gateway that needs one fails here and is rebuilt on its own. */
  const rebuildGateways = (gateways: readonly EgressGateway[]) =>
    run(
      'rebuild',
      gateways,
      async gateway => {
        const result = await api.rebuild(gateway.id, {})
        if (!result.ok) return result
        if (result.data.status === 'restart-needed')
          throw new Error(
            `${gateway.name} needs a restart of ${gateway.containerName}. Rebuild it on its own to allow that.`
          )
        onRebuilt(result.data.result.gateway)
        return result
      },
      { successTitle: 'Selected gateways rebuilt', failureTitle: 'Some gateways could not be rebuilt' }
    )

  const testSelected = async () => {
    if (pendingRef.current || testable.length === 0) return
    setTestingIds(new Set(testable.map(gateway => gateway.id)))
    try {
      await run(
        'test',
        testable,
        async gateway => {
          const result = await api.test(gateway.id)
          if (result.ok) onTested(gateway, result.data)
          return result
        },
        { successTitle: 'Selected gateways reach the internet', failureTitle: 'Some gateways could not be tested' }
      )
    } finally {
      setTestingIds(noIds)
    }
  }

  const confirm = async () => {
    if (!confirmation) return
    if (confirmation.kind === 'delete') await deleteGateways(confirmation.gateways)
    else await rebuildGateways(confirmation.gateways)
    setConfirmOpen(false)
  }

  return {
    pending,
    testingIds,
    deletable,
    rebuildable,
    testable,
    confirmation,
    confirmOpen,
    askDelete: () => ask('delete', deletable),
    askRebuild: () => ask('rebuild', rebuildable),
    testSelected,
    confirm,
    cancel: () => {
      if (!pendingRef.current) setConfirmOpen(false)
    },
    closed: () => setConfirmation(null)
  }
}
