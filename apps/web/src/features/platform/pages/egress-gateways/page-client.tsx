'use client'

import { useState } from 'react'
import { IconExternalLink, IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { toast } from '@/hooks/use-toast'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { exitCountryName } from '@/shared/model/network/egress-gateway-state'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { canTestGateway } from './egress-gateway-bulk-actions'
import { egressGatewaysServerApi, type EgressGatewaysApi } from './egress-gateways-api'
import { AddEgressGatewayDialog } from './ui/add-egress-gateway-dialog'
import {
  AttachEgressGatewayDialog,
  attachOutcomeToast,
  type EgressGatewayAttachMode
} from './ui/attach-egress-gateway-dialog'
import { DeleteEgressGatewayDialog } from './ui/delete-egress-gateway-dialog'
import { EditEgressGatewayDialog } from './ui/edit-egress-gateway-dialog'
import { EgressGatewayDetailsDialog } from './ui/egress-gateway-details-dialog'
import { EgressGatewaysGrid } from './ui/egress-gateways-grid'
import type { EgressGateway, EgressGatewayExitIpTest, EgressGatewayList } from '@/shared/contracts/egress-gateways'

// Gateway states change as VPN containers restart and tunnels reconnect.
const refreshIntervalMs = 10_000

const emptyList: EgressGatewayList = { availability: { available: true, reason: null }, gateways: [] }

const replaceGateway = (list: EgressGatewayList, gateway: EgressGateway): EgressGatewayList => ({
  ...list,
  gateways: list.gateways.some(item => item.id === gateway.id)
    ? list.gateways.map(item => (item.id === gateway.id ? gateway : item))
    : [...list.gateways, gateway]
})

const withExitIpTest = (
  list: EgressGatewayList,
  gateway: EgressGateway,
  { exitIp, country, testedAt }: EgressGatewayExitIpTest
) =>
  replaceGateway(list, {
    ...(list.gateways.find(item => item.id === gateway.id) ?? gateway),
    lastExitIp: exitIp,
    lastExitCountry: country,
    lastTestedAt: testedAt
  })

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

/** Gateways that wait on a change to their VPN container; Rebroid cannot fix them by retrying. */
const SetupRequiredNotices = ({
  gateways,
  canAttach,
  onOpen,
  onAttach
}: {
  gateways: EgressGateway[]
  canAttach: boolean
  onOpen: (gateway: EgressGateway) => void
  onAttach: (gateway: EgressGateway) => void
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
          description={
            gateway.problem === 'route-conflict'
              ? `Docker cannot attach network ${gateway.egressNetworkName} to ${gateway.containerName} ` +
                "while its VPN tunnel is up. Rebroid can attach it by adjusting the tunnel's routes for a moment, " +
                'without restarting anything.'
              : (gateway.stateReason ?? undefined)
          }
          actions={
            <>
              {gateway.problem === 'route-conflict' && canAttach ? (
                <Button
                  size='sm'
                  onClick={() => onAttach(gateway)}
                >
                  Attach for me…
                </Button>
              ) : null}
              <Button
                variant='outline'
                size='sm'
                onClick={() => onOpen(gateway)}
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
  api = egressGatewaysServerApi
}: {
  initialList?: EgressGatewayList
  loading?: boolean
  /** Set when the first read failed; the page shows the failure instead of an empty list. */
  requestId?: string
  api?: EgressGatewaysApi
}) => {
  const [list, setList] = useState(initialList ?? emptyList)
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<EgressGateway | null>(null)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [repairing, setRepairing] = useState<{ id: string; mode: EgressGatewayAttachMode } | null>(null)
  const failed = !loading && !initialList
  const available = list.availability.available
  // Follow the refreshed list, so an open dialog shows the gateway's current state.
  const opened = list.gateways.find(gateway => gateway.id === openId) ?? null
  const editing = list.gateways.find(gateway => gateway.id === editingId) ?? null
  const repaired = list.gateways.find(gateway => gateway.id === repairing?.id) ?? null

  useVisibilityAwareInterval({
    enabled: !loading && !failed,
    intervalMs: refreshIntervalMs,
    task: async () => {
      const result = await api.list()
      if (result.ok) setList(result.data)
    }
  })

  const testGateway = async (gateway: EgressGateway) => {
    setTestingId(gateway.id)
    try {
      const result = await api.test(gateway.id)
      if (!result.ok) {
        toast({
          title: `Could not test ${gateway.name}`,
          description: result.error.message,
          requestId: result.error.requestId,
          errorCode: result.error.code,
          variant: 'danger'
        })
        return
      }
      const { exitIp, country } = result.data
      setList(current => withExitIpTest(current, gateway, result.data))
      const countryName = exitCountryName(country)
      toast({
        title: `${gateway.name} reaches the internet`,
        description: countryName ? `Exit IP ${exitIp} in ${countryName}.` : `Exit IP ${exitIp}.`,
        variant: 'success'
      })
    } finally {
      setTestingId(null)
    }
  }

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
              onOpen={gateway => setOpenId(gateway.id)}
              onAttach={gateway => setRepairing({ id: gateway.id, mode: 'attach' })}
            />
            <EgressGatewaysGrid
              gateways={list.gateways}
              loading={loading}
              testingId={testingId}
              canTest={available}
              canAdd={available}
              onAdd={() => setAdding(true)}
              onTest={gateway => void testGateway(gateway)}
              onOpen={gateway => setOpenId(gateway.id)}
              onEdit={gateway => setEditingId(gateway.id)}
              onAttach={gateway => setRepairing({ id: gateway.id, mode: 'attach' })}
              onRebuild={gateway => setRepairing({ id: gateway.id, mode: 'rebuild' })}
              onDelete={setDeleting}
              api={api}
              onDeleted={ids =>
                setList(current => ({ ...current, gateways: current.gateways.filter(item => !ids.has(item.id)) }))
              }
              onRebuilt={gateway => setList(current => replaceGateway(current, gateway))}
              onTested={(gateway, test) => setList(current => withExitIpTest(current, gateway, test))}
            />
          </>
        )}
      </PageContent>
      <AddEgressGatewayDialog
        open={adding}
        api={api}
        onOpenChange={setAdding}
        onCreated={gateway => {
          setList(current => replaceGateway(current, gateway))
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
          canTest={available && canTestGateway(opened)}
          canRepair={available}
          testing={testingId === opened.id}
          onTest={() => void testGateway(opened)}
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
            setList(current => replaceGateway(current, gateway))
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
            setList(current => replaceGateway(current, result.gateway))
            toast(attachOutcomeToast(repairing.mode, result))
          }}
          onClosed={() => setRepairing(null)}
        />
      ) : null}
      {deleting ? (
        <DeleteEgressGatewayDialog
          key={deleting.id}
          gateway={deleting}
          api={api}
          onDeleted={gateway =>
            setList(current => ({ ...current, gateways: current.gateways.filter(item => item.id !== gateway.id) }))
          }
          onClosed={() => setDeleting(null)}
        />
      ) : null}
    </StandardPage>
  )
}
