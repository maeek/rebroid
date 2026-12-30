'use client'

import { useState } from 'react'
import { IconExternalLink, IconPlus } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { useStreamedPage } from '@/hooks/use-streamed'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { docsHref } from '@/shared/model/docs-links'
import { forgetSeen } from '@/shared/model/seen-pages'
import { pagePath } from '@/shared/navigation/path'
import { ActionsWait } from '@/shared/ui/actions-wait'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { AddEgressGatewayDialog } from '@/shared/ui/network/add-egress-gateway-dialog'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { canTestGateway } from './egress-gateway-bulk-actions'
import { addGateway, updateListedGateway, withCreated, withExitIpTest, withoutGateways } from './egress-gateway-list'
import { egressGatewaysServerApi, type EgressGatewaysApi } from './egress-gateways-api'
import {
  AttachEgressGatewayDialog,
  attachOutcomeToast,
  type EgressGatewayAttachMode
} from './ui/attach-egress-gateway-dialog'
import { DeleteEgressGatewayDialog } from './ui/delete-egress-gateway-dialog'
import { EditEgressGatewayDialog } from './ui/edit-egress-gateway-dialog'
import { EgressGatewayDetailsDialog, type EgressGatewayDetailsStep } from './ui/egress-gateway-details-dialog'
import { EgressGatewaysGrid } from './ui/egress-gateways-grid'
import { useEgressGatewayBulkActions } from './use-egress-gateway-bulk-actions'
import type { EgressGatewayTranslator } from './egress-gateway-translator'
import type { EgressGateway, EgressGatewayList } from '@/shared/contracts/egress-gateways'
import type { PageRead, Streamed } from '@/shared/model/streamed'

// Gateway states change as VPN containers restart and tunnels reconnect.
const refreshIntervalMs = 10_000

const emptyList: EgressGatewayList = { availability: { available: true, reason: null }, gateways: [] }

/** Closing the restart prompt leaves the gateway as it was, including a Keep attached choice made in it. */
const declinedRestartToast = (t: EgressGatewayTranslator, gateway: EgressGateway, keepAttachedChanged: boolean) => {
  const unchanged = keepAttachedChanged
    ? t('toasts.notAttachedKeep', { keepAttached: gateway.keepAttached ? 'on' : 'off' })
    : t('toasts.notAttached')
  return {
    title: t('toasts.notRestartedTitle', { container: gateway.containerName }),
    description: unchanged,
    variant: 'neutral' as const
  }
}

const hostRequirementsHref = docsHref('egress-gateways#host-requirements')

// The orchestrator's reasons when a feature is off; those are fixed under System → Features, not on the host.
const featureOffReasons = new Set(['Firewall enforcement is turned off.', 'Egress gateways are turned off.'])

const UnavailableNotice = ({ list }: { list: EgressGatewayList }) => {
  const t = useTranslations('platformEgressGateways.unavailable')
  if (list.availability.available) return null
  const routed = list.gateways.some(gateway => gateway.deviceCount > 0)
  const reason = list.availability.reason ?? t('fallbackReason')
  const featureOff = featureOffReasons.has(reason)
  return (
    <Notice
      tone='warning'
      title={t('title')}
      description={[reason, routed ? t('routed') : null, featureOff ? t('featureOff') : t('hostSetup')]
        .filter(Boolean)
        .join(' ')}
      actions={
        featureOff ? (
          <Button
            asChild
            variant='outline'
            size='sm'
          >
            <Link href={pagePath('/admin/system/features')}>{t('openFeatures')}</Link>
          </Button>
        ) : (
          <Button
            asChild
            variant='outline'
            size='sm'
          >
            <a
              href={hostRequirementsHref}
              target='_blank'
              rel='noreferrer'
            >
              {t('hostRequirements')}
              <IconExternalLink
                aria-hidden
                className='size-4'
              />
            </a>
          </Button>
        )
      }
    />
  )
}

const setupRequiredDescription = (t: EgressGatewayTranslator, gateway: EgressGateway, canAttach: boolean) => {
  if (gateway.problem !== 'route-conflict') return gateway.stateReason ?? undefined
  const values = { network: gateway.egressNetworkName, container: gateway.containerName }
  return canAttach ? t('setupRequired.canAttach', values) : t('setupRequired.cannotAttach', values)
}

/** Gateways that wait on a change to their VPN container; Rebroid cannot fix them by retrying. */
const SetupRequiredNotices = ({
  gateways,
  canAttach,
  onOpen
}: {
  gateways: EgressGateway[]
  canAttach: boolean
  onOpen: (gateway: EgressGateway, step: EgressGatewayDetailsStep) => void
}) => {
  const t = useTranslations('platformEgressGateways')
  const waiting = gateways.filter(gateway => gateway.state === 'setup-required')
  if (!waiting.length) return null
  return (
    <div className='grid gap-2'>
      {waiting.map(gateway => (
        <Notice
          key={gateway.id}
          tone='warning'
          title={t('setupRequired.title', { name: gateway.name })}
          description={setupRequiredDescription(t, gateway, canAttach)}
          actions={
            <>
              {gateway.problem === 'route-conflict' ? (
                <Button
                  size='sm'
                  onClick={() => onOpen(gateway, 'setup')}
                >
                  {t('actions.completeSetup')}
                </Button>
              ) : null}
              <Button
                variant='outline'
                size='sm'
                onClick={() => onOpen(gateway, 'overview')}
              >
                {t('actions.details')}
              </Button>
            </>
          }
        />
      ))}
    </div>
  )
}

export const EgressGatewaysPageClient = ({
  initialList,
  loading = false,
  outdated = false,
  onChanged,
  requestId,
  canViewContainers = false,
  api = egressGatewaysServerApi
}: {
  initialList?: EgressGatewayList
  loading?: boolean
  /** The list is from an earlier visit. It can be read, and its actions wait for the new one. */
  outdated?: boolean
  /** The list differs from what was read, so nobody should be shown that again. */
  onChanged?: () => void
  /** Whether the viewer may open runtime containers, so a gateway's container links to it. */
  canViewContainers?: boolean
  /** Set when the first read failed; the page shows the failure instead of an empty list. */
  requestId?: string
  api?: EgressGatewaysApi
}) => {
  const t = useTranslations('platformEgressGateways')
  const [list, setListState] = useState(initialList ?? emptyList)
  const [createdEarly, setCreatedEarly] = useState<EgressGateway[]>([])
  const waiting = loading || outdated
  const setList: typeof setListState = change => {
    setListState(change)
    onChanged?.()
  }
  useValueChange([initialList, outdated], () => {
    if (!initialList) return
    setListState(withCreated(initialList, createdEarly))
    if (!outdated) setCreatedEarly([])
  })
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [openStep, setOpenStep] = useState<Exclude<EgressGatewayDetailsStep, 'manual'>>('overview')
  const [deleting, setDeleting] = useState<EgressGateway | null>(null)
  const [repairing, setRepairing] = useState<{ id: string; mode: EgressGatewayAttachMode } | null>(null)
  const failed = !loading && !initialList
  const available = list.availability.available
  // Follow the refreshed list, so an open dialog shows the gateway's current state.
  // One that is chosen in an outdated list opens when the new list has it.
  const current = outdated ? [] : list.gateways
  const opened = current.find(gateway => gateway.id === openId) ?? null
  const editing = current.find(gateway => gateway.id === editingId) ?? null
  const repaired = current.find(gateway => gateway.id === repairing?.id) ?? null
  const selection = useRowSelection(list.gateways)
  const bulk = useEgressGatewayBulkActions({
    api,
    selected: list.gateways.filter(gateway => selection.selectedIds.has(gateway.id)),
    available,
    deselect: selection.deselect,
    onDeleted: ids => setList(listed => withoutGateways(listed, ids)),
    onRebuilt: gateway => setList(listed => updateListedGateway(listed, gateway)),
    onTested: (gateway, test) => setList(listed => withExitIpTest(listed, gateway.id, test))
  })

  const refreshList = async () => {
    const result = await api.list()
    if (result.ok) setListState(result.data)
  }

  useVisibilityAwareInterval({
    enabled: !waiting && !failed,
    intervalMs: refreshIntervalMs,
    task: refreshList
  })

  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        page='/admin/networking/egress-gateways'
        description={t('page.description')}
        actions={
          // While the host can't route, the notice below says why and what to do instead.
          available ? (
            <Button
              size='sm'
              disabled={failed}
              onClick={() => setAdding(true)}
            >
              <IconPlus className='size-4' />
              {t('actions.add')}
            </Button>
          ) : null
        }
      />
      <PageContent>
        {failed ? (
          <PageLoadFailure
            requestId={requestId}
            title={t('page.loadFailureTitle')}
            description={t('page.loadFailureDescription')}
          />
        ) : (
          <>
            <UnavailableNotice list={list} />
            <SetupRequiredNotices
              gateways={current}
              canAttach={available}
              onOpen={(gateway, step) => {
                setOpenStep(step === 'setup' ? 'setup' : 'overview')
                setOpenId(gateway.id)
              }}
            />
            <ActionsWait waiting={outdated}>
              <EgressGatewaysGrid
                gateways={list.gateways}
                loading={loading}
                available={available}
                canAdd={available}
                selection={selection}
                bulk={bulk}
                onAdd={() => setAdding(true)}
                onOpen={gateway => {
                  setOpenStep('overview')
                  setOpenId(gateway.id)
                }}
                onEdit={gateway => setEditingId(gateway.id)}
                onAttach={gateway => setRepairing({ id: gateway.id, mode: 'attach' })}
                onRebuild={gateway => setRepairing({ id: gateway.id, mode: 'rebuild' })}
                onDelete={setDeleting}
              />
            </ActionsWait>
          </>
        )}
      </PageContent>
      <AddEgressGatewayDialog
        open={adding}
        api={api}
        onOpenChange={setAdding}
        onCreated={gateway => {
          setList(listed => addGateway(listed, gateway))
          if (waiting) setCreatedEarly(created => [...created, gateway])
          toast({
            title: t('toasts.addedTitle', { name: gateway.name }),
            description: t('toasts.connecting'),
            variant: 'success'
          })
        }}
      />
      {opened ? (
        <EgressGatewayDetailsDialog
          key={opened.id}
          gateway={opened}
          canViewContainers={canViewContainers}
          initialStep={openStep}
          canTest={available && canTestGateway(opened) && !bulk.isTouched(opened.id)}
          canRepair={available && !bulk.isTouched(opened.id)}
          testing={bulk.isTesting(opened.id)}
          onTest={() => void bulk.testGateway(opened)}
          onEdit={() => setEditingId(opened.id)}
          onAttach={() => setRepairing({ id: opened.id, mode: 'attach' })}
          onRebuild={() => setRepairing({ id: opened.id, mode: 'rebuild' })}
          onClosed={() => setOpenId(null)}
        />
      ) : null}
      {editing ? (
        <EditEgressGatewayDialog
          key={editing.id}
          gateway={editing}
          api={api}
          canMove={available}
          onSaved={gateway => {
            setList(listed => updateListedGateway(listed, gateway))
            if (gateway.containerName !== editing.containerName)
              toast({
                title: t('toasts.movedTitle', { name: gateway.name, container: gateway.containerName }),
                description: t('toasts.connecting'),
                variant: 'success'
              })
          }}
          onClosed={() => setEditingId(null)}
        />
      ) : null}
      {repaired && repairing ? (
        <AttachEgressGatewayDialog
          key={`${repaired.id}-${repairing.mode}`}
          gateway={repaired}
          mode={repairing.mode}
          api={api}
          onDone={result => {
            setList(listed => updateListedGateway(listed, result.gateway))
            toast(attachOutcomeToast(t, repairing.mode, result))
          }}
          onRefresh={refreshList}
          onDeclined={keepAttachedChanged => toast(declinedRestartToast(t, repaired, keepAttachedChanged))}
          onClosed={() => setRepairing(null)}
        />
      ) : null}
      {deleting ? (
        <DeleteEgressGatewayDialog
          key={deleting.id}
          gateway={deleting}
          api={api}
          onDeleted={gateway => setList(listed => withoutGateways(listed, new Set([gateway.id])))}
          onClosed={() => setDeleting(null)}
        />
      ) : null}
    </StandardPage>
  )
}

/** The page while its list is still on its way, with what this browser saw last. */
export const EgressGatewaysPage = ({
  source,
  canViewContainers
}: {
  /** Without it the page is loading. */
  source?: Streamed<PageRead<EgressGatewayList>>
  canViewContainers?: boolean
}) => {
  const client = useQueryClient()
  const { data, outdated, failure } = useStreamedPage(source, '/admin/networking/egress-gateways', '')
  return (
    <EgressGatewaysPageClient
      initialList={data}
      loading={!data && !failure}
      outdated={outdated}
      requestId={failure?.requestId}
      canViewContainers={canViewContainers}
      onChanged={() => forgetSeen(client, '/admin/networking/egress-gateways')}
    />
  )
}
