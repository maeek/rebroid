'use client'

import { useState } from 'react'
import { IconExternalLink, IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { toast } from '@/hooks/use-toast'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { AddEgressGatewayDialog } from '@/shared/ui/network/add-egress-gateway-dialog'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { canTestGateway } from './egress-gateway-bulk-actions'
import { addGateway, updateListedGateway, withExitIpTest, withoutGateways } from './egress-gateway-list'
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
import type { EgressGateway, EgressGatewayList } from '@/shared/contracts/egress-gateways'

// Gateway states change as VPN containers restart and tunnels reconnect.
const refreshIntervalMs = 10_000

const emptyList: EgressGatewayList = { availability: { available: true, reason: null }, gateways: [] }

/** Closing the restart prompt leaves the gateway as it was, including a Keep attached choice made in it. */
const declinedRestartToast = (gateway: EgressGateway, keepAttachedChanged: boolean) => {
  const keepAttached = gateway.keepAttached ? 'on' : 'off'
  const unchanged = keepAttachedChanged
    ? `The network is not attached and Keep attached stays ${keepAttached}.`
    : 'The network is not attached.'
  return { title: `${gateway.containerName} was not restarted`, description: unchanged, variant: 'neutral' as const }
}

const hostRequirementsHref = 'https://github.com/maeek/rebroid/blob/main/docs/egress-gateways.md#host-requirements'

// The orchestrator's reasons when a feature is off; those are fixed under Feature management, not on the host.
const featureOffReasons = new Set(['Firewall enforcement is turned off.', 'Egress gateways are turned off.'])

const UnavailableNotice = ({ list }: { list: EgressGatewayList }) => {
  if (list.availability.available) return null
  const routed = list.gateways.some(gateway => gateway.deviceCount > 0)
  const reason = list.availability.reason ?? 'This host cannot route devices through egress gateways.'
  const featureOff = featureOffReasons.has(reason)
  return (
    <Notice
      tone='warning'
      title='Egress gateways are unavailable'
      description={[
        reason,
        routed ? 'Devices that use a gateway have no internet until this is fixed.' : null,
        featureOff
          ? 'Turn it on under Feature management to add gateways.'
          : 'Gateways can be added once the host meets the requirements in the guide.'
      ]
        .filter(Boolean)
        .join(' ')}
      actions={
        featureOff ? (
          <Button
            asChild
            variant='outline'
            size='sm'
          >
            <Link href='/platform/features'>Open Feature management</Link>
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
              Host requirements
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

const setupRequiredDescription = (gateway: EgressGateway, canAttach: boolean) => {
  if (gateway.problem !== 'route-conflict') return gateway.stateReason ?? undefined
  const conflict =
    `Docker cannot attach network ${gateway.egressNetworkName} to ${gateway.containerName} ` +
    'while its VPN tunnel is up.'
  const next = canAttach
    ? 'Rebroid can attach it for you, or you can attach it manually.'
    : 'Rebroid cannot attach it while egress gateways are unavailable, so attach it manually.'
  return `${conflict} ${next}`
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
  const waiting = gateways.filter(gateway => gateway.state === 'setup-required')
  if (!waiting.length) return null
  return (
    <div className='grid gap-2'>
      {waiting.map(gateway => (
        <Notice
          key={gateway.id}
          tone='warning'
          title={`${gateway.name} needs a change to its VPN container`}
          description={setupRequiredDescription(gateway, canAttach)}
          actions={
            <>
              {gateway.problem === 'route-conflict' ? (
                <Button
                  size='sm'
                  onClick={() => onOpen(gateway, 'setup')}
                >
                  Complete setup
                </Button>
              ) : null}
              <Button
                variant='outline'
                size='sm'
                onClick={() => onOpen(gateway, 'overview')}
              >
                Details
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
  requestId,
  canViewContainers = false,
  api = egressGatewaysServerApi
}: {
  initialList?: EgressGatewayList
  loading?: boolean
  /** Whether the viewer may open runtime containers, so a gateway's container links to it. */
  canViewContainers?: boolean
  /** Set when the first read failed; the page shows the failure instead of an empty list. */
  requestId?: string
  api?: EgressGatewaysApi
}) => {
  const [list, setList] = useState(initialList ?? emptyList)
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [openStep, setOpenStep] = useState<Exclude<EgressGatewayDetailsStep, 'manual'>>('overview')
  const [deleting, setDeleting] = useState<EgressGateway | null>(null)
  const [repairing, setRepairing] = useState<{ id: string; mode: EgressGatewayAttachMode } | null>(null)
  const failed = !loading && !initialList
  const available = list.availability.available
  // Follow the refreshed list, so an open dialog shows the gateway's current state.
  const opened = list.gateways.find(gateway => gateway.id === openId) ?? null
  const editing = list.gateways.find(gateway => gateway.id === editingId) ?? null
  const repaired = list.gateways.find(gateway => gateway.id === repairing?.id) ?? null
  const selection = useRowSelection(list.gateways)
  const bulk = useEgressGatewayBulkActions({
    api,
    selected: list.gateways.filter(gateway => selection.selectedIds.has(gateway.id)),
    available,
    deselect: selection.deselect,
    onDeleted: ids => setList(current => withoutGateways(current, ids)),
    onRebuilt: gateway => setList(current => updateListedGateway(current, gateway)),
    onTested: (gateway, test) => setList(current => withExitIpTest(current, gateway.id, test))
  })

  const refreshList = async () => {
    const result = await api.list()
    if (result.ok) setList(result.data)
  }

  useVisibilityAwareInterval({
    enabled: !loading && !failed,
    intervalMs: refreshIntervalMs,
    task: refreshList
  })

  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        section={{ label: 'Networking' }}
        title='Egress gateways'
        description='Route device internet traffic through VPN containers you already run.'
        actions={
          // While the host can't route, the notice below says why and what to do instead.
          available ? (
            <Button
              size='sm'
              disabled={loading || failed}
              onClick={() => setAdding(true)}
            >
              <IconPlus className='size-4' />
              Add gateway
            </Button>
          ) : null
        }
      />
      <PageContent>
        {failed ? (
          <PageLoadFailure
            requestId={requestId}
            title='Unable to load egress gateways'
            description='Try again in a moment. If the runtime service stays offline, check System health.'
          />
        ) : (
          <>
            <UnavailableNotice list={list} />
            <SetupRequiredNotices
              gateways={list.gateways}
              canAttach={available}
              onOpen={(gateway, step) => {
                setOpenStep(step === 'setup' ? 'setup' : 'overview')
                setOpenId(gateway.id)
              }}
            />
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
          </>
        )}
      </PageContent>
      <AddEgressGatewayDialog
        open={adding}
        api={api}
        onOpenChange={setAdding}
        onCreated={gateway => {
          setList(current => addGateway(current, gateway))
          toast({
            title: `${gateway.name} added`,
            description: 'Rebroid is connecting to the container. Test the gateway once it shows Connected.',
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
            setList(current => updateListedGateway(current, gateway))
            if (gateway.containerName !== editing.containerName)
              toast({
                title: `${gateway.name} now uses ${gateway.containerName}`,
                description: 'Rebroid is connecting to the container. Test the gateway once it shows Connected.',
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
            setList(current => updateListedGateway(current, result.gateway))
            toast(attachOutcomeToast(repairing.mode, result))
          }}
          onRefresh={refreshList}
          onDeclined={keepAttachedChanged => toast(declinedRestartToast(repaired, keepAttachedChanged))}
          onClosed={() => setRepairing(null)}
        />
      ) : null}
      {deleting ? (
        <DeleteEgressGatewayDialog
          key={deleting.id}
          gateway={deleting}
          api={api}
          onDeleted={gateway => setList(current => withoutGateways(current, new Set([gateway.id])))}
          onClosed={() => setDeleting(null)}
        />
      ) : null}
    </StandardPage>
  )
}
