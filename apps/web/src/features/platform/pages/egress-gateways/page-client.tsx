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
import { egressGatewaysServerApi, type EgressGatewaysApi } from './egress-gateways-api'
import { AddEgressGatewayDialog } from './ui/add-egress-gateway-dialog'
import { DeleteEgressGatewayDialog } from './ui/delete-egress-gateway-dialog'
import { EgressGatewaysGrid } from './ui/egress-gateways-grid'
import { RenameEgressGatewayDialog } from './ui/rename-egress-gateway-dialog'
import type { EgressGateway, EgressGatewayList } from '@/shared/contracts/egress-gateways'

// Gateway states change as VPN containers restart and tunnels reconnect.
const refreshIntervalMs = 10_000

const emptyList: EgressGatewayList = { availability: { available: true, reason: null }, gateways: [] }

const replaceGateway = (list: EgressGatewayList, gateway: EgressGateway): EgressGatewayList => ({
  ...list,
  gateways: list.gateways.some(item => item.id === gateway.id)
    ? list.gateways.map(item => (item.id === gateway.id ? gateway : item))
    : [...list.gateways, gateway]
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
  const [renaming, setRenaming] = useState<EgressGateway | null>(null)
  const [deleting, setDeleting] = useState<EgressGateway | null>(null)
  const [testingId, setTestingId] = useState<string | null>(null)
  const failed = !loading && !initialList
  const available = list.availability.available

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
          variant: 'danger'
        })
        return
      }
      const { exitIp, country, testedAt } = result.data
      setList(current =>
        replaceGateway(current, {
          ...(current.gateways.find(item => item.id === gateway.id) ?? gateway),
          lastExitIp: exitIp,
          lastExitCountry: country,
          lastTestedAt: testedAt
        })
      )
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
            <EgressGatewaysGrid
              gateways={list.gateways}
              loading={loading}
              testingId={testingId}
              canTest={available}
              canAdd={available}
              onAdd={() => setAdding(true)}
              onTest={gateway => void testGateway(gateway)}
              onRename={setRenaming}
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
          setList(current => replaceGateway(current, gateway))
          toast({
            title: `${gateway.name} added`,
            description: 'Rebroid is connecting to the container. Test the gateway once it shows Connected.',
            variant: 'success'
          })
        }}
      />
      {renaming ? (
        <RenameEgressGatewayDialog
          key={renaming.id}
          gateway={renaming}
          api={api}
          onRenamed={gateway => setList(current => replaceGateway(current, gateway))}
          onClosed={() => setRenaming(null)}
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
