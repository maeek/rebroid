'use client'

import { useMemo, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { ActionResultError, type ActionResult } from '@/shared/actions/action-result'
import { reportBulkResults, runBulkItems } from '@/shared/ui/data-grid/run-bulk-action'
import { canDeleteGateway, canTestGateway, type EgressGatewayBulkConfirmation } from './egress-gateway-bulk-actions'
import { exitCountryNameIn } from './egress-gateway-text'
import type { EgressGatewaysApi } from './egress-gateways-api'
import type { BulkItemResult } from '@/shared/actions/bulk-action-results'
import type { EgressGateway, EgressGatewayExitIpTest } from '@/shared/contracts/egress-gateways'

export type EgressGatewayBulkPending = 'delete' | 'rebuild' | 'test'

const noIds: ReadonlySet<string> = new Set()

const withId = (ids: ReadonlySet<string>, id: string): ReadonlySet<string> => new Set([...ids, id])

const withoutId = (ids: ReadonlySet<string>, id: string): ReadonlySet<string> =>
  ids.has(id) ? new Set([...ids].filter(item => item !== id)) : ids

/**
 * Test, Rebuild and Delete for the selected gateways, one summary toast each, and the test of a single gateway. Each
 * bulk action includes only the gateways its single-row action would allow; failed gateways stay selected. It is the
 * one place that knows which gateways are being tested or touched by a bulk action, so the rows, the details dialog
 * and the single-row actions agree.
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
  api: Pick<EgressGatewaysApi, 'removeMany' | 'rebuildMany' | 'test' | 'testMany'>
  selected: readonly EgressGateway[]
  /** Whether the host can route; Test and Rebuild need it. */
  available: boolean
  deselect: (ids: ReadonlySet<string>) => void
  onDeleted: (ids: ReadonlySet<string>) => void
  onRebuilt: (gateway: EgressGateway) => void
  onTested: (gateway: EgressGateway, test: EgressGatewayExitIpTest) => void
}) => {
  const t = useTranslations('platformEgressGateways')
  const locale = useLocale()
  const failureText = useFailureText()
  const [active, setActive] = useState<{ kind: EgressGatewayBulkPending; ids: ReadonlySet<string> } | null>(null)
  const [singleTestIds, setSingleTestIds] = useState(noIds)
  const [confirmation, setConfirmation] = useState<EgressGatewayBulkConfirmation | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  // Read before the state above re-renders, so a double click cannot start the same work twice.
  const activeRef = useRef<ReadonlySet<string> | null>(null)
  const singleTestRef = useRef(new Set<string>())

  const pending = active?.kind ?? null
  /** Gateways a running bulk action acts on; their own Test, Rebuild and Delete wait for it. */
  const touchedIds = active?.ids ?? noIds
  const testingIds = useMemo(
    () => (active?.kind === 'test' ? new Set([...active.ids, ...singleTestIds]) : singleTestIds),
    [active, singleTestIds]
  )

  const deletable = selected.filter(canDeleteGateway)
  const rebuildable = available ? [...selected] : []
  const testable = available ? selected.filter(canTestGateway) : []

  const run = async <T>(
    kind: EgressGatewayBulkPending,
    gateways: readonly EgressGateway[],
    perform: (ids: string[]) => Promise<ActionResult<ActionResult<T>[]>>,
    titles: { successTitle: string; failureTitle: string },
    /** Takes each gateway's result as it arrives; a returned error makes the gateway count as failed. */
    accept?: (gateway: EgressGateway, value: T) => Error | undefined
  ) => {
    if (activeRef.current || gateways.length === 0) return noIds
    const ids = new Set(gateways.map(gateway => gateway.id))
    activeRef.current = ids
    setActive({ kind, ids })
    try {
      const results: BulkItemResult<T>[] = []
      await runBulkItems(
        gateways,
        items => perform(items.map(gateway => gateway.id)),
        (result, index) => {
          const reason = 'ok' in result && result.ok ? accept?.(gateways[index], result.data) : undefined
          results.push(reason ? { status: 'rejected', reason } : result)
        }
      )
      const succeededIds = reportBulkResults(failureText, gateways, results, titles)
      deselect(succeededIds)
      return succeededIds
    } finally {
      activeRef.current = null
      setActive(null)
    }
  }

  const ask = (kind: EgressGatewayBulkConfirmation['kind'], gateways: EgressGateway[]) => {
    if (activeRef.current || gateways.length === 0) return
    setConfirmation({ kind, gateways, skipped: selected.length - gateways.length })
    setConfirmOpen(true)
  }

  const deleteGateways = async (gateways: readonly EgressGateway[]) => {
    const deleted = await run('delete', gateways, api.removeMany, {
      successTitle: t('bulk.deletedTitle'),
      failureTitle: t('bulk.deleteFailedTitle')
    })
    if (deleted.size) onDeleted(deleted)
  }

  /** Never restarts a VPN container: a gateway that needs one fails here and is rebuilt on its own. */
  const rebuildGateways = (gateways: readonly EgressGateway[]) =>
    run(
      'rebuild',
      gateways,
      api.rebuildMany,
      { successTitle: t('bulk.rebuiltTitle'), failureTitle: t('bulk.rebuildFailedTitle') },
      (gateway, outcome) => {
        if (outcome.status === 'restart-needed')
          return new Error(t('bulk.needsRestart', { name: gateway.name, container: gateway.containerName }))
        onRebuilt(outcome.result.gateway)
        return undefined
      }
    )

  const testSelected = async () => {
    if (singleTestRef.current.size) return
    await run(
      'test',
      testable,
      api.testMany,
      { successTitle: t('bulk.testedTitle'), failureTitle: t('bulk.testFailedTitle') },
      (gateway, test) => {
        onTested(gateway, test)
        return undefined
      }
    )
  }

  /** Tests one gateway unless it is already being tested or a bulk action is acting on it. */
  const testGateway = async (gateway: EgressGateway) => {
    if (singleTestRef.current.has(gateway.id) || activeRef.current?.has(gateway.id)) return
    singleTestRef.current.add(gateway.id)
    setSingleTestIds(current => withId(current, gateway.id))
    try {
      const result = await api.test(gateway.id)
      if (!result.ok) {
        toast({
          title: t('toasts.testFailedTitle', { name: gateway.name }),
          ...failureText.toastFields(new ActionResultError(result.error)),
          variant: 'danger'
        })
        return
      }
      const { exitIp, country } = result.data
      onTested(gateway, result.data)
      const countryName = exitCountryNameIn(country, locale)
      toast({
        title: t('toasts.testedTitle', { name: gateway.name }),
        description: countryName
          ? t('toasts.exitIpInCountry', { ip: exitIp, country: countryName })
          : t('toasts.exitIp', { ip: exitIp }),
        variant: 'success'
      })
    } finally {
      singleTestRef.current.delete(gateway.id)
      setSingleTestIds(current => withoutId(current, gateway.id))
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
    isTesting: (id: string) => testingIds.has(id),
    /** Whether a bulk action acts on the gateway now; its own Test, Rebuild and Delete wait until it ends. */
    isTouched: (id: string) => touchedIds.has(id),
    /** Bulk Test waits for every other test and bulk action, so no gateway is tested twice at once. */
    testSelectedBlocked: pending !== null || testingIds.size > 0,
    deletable,
    rebuildable,
    testable,
    confirmation,
    confirmOpen,
    askDelete: () => ask('delete', deletable),
    askRebuild: () => ask('rebuild', rebuildable),
    testSelected,
    testGateway,
    confirm,
    cancel: () => {
      if (!activeRef.current) setConfirmOpen(false)
    },
    closed: () => setConfirmation(null)
  }
}

export type EgressGatewayBulkActions = ReturnType<typeof useEgressGatewayBulkActions>
