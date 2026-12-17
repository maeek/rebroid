'use client'

import { useMemo, useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { VirtualMachineEventsProvider } from '@/shared/model/virtual-machines/use-virtual-machine-events'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { AddHostDialog } from './add-host-dialog'
import { HostsGrid } from './hosts-grid'
import { useLiveHosts } from './use-live-hosts'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const HostsPage = ({
  initialHosts,
  initialConsoles,
  featureEnabled
}: {
  initialHosts: VirtualMachineHost[]
  initialConsoles?: HostConsoleStates
  featureEnabled: boolean
}) => {
  const t = useTranslations('virtualMachines.hosts')
  const navigation = useTranslations('shell.navigation')
  const [adding, setAdding] = useState(false)
  const { hosts, list, consoles } = useLiveHosts(initialHosts, featureEnabled, initialConsoles)
  const machineCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const status of list?.hosts ?? []) {
      if (status.available) counts.set(status.hostId, 0)
    }
    for (const machine of list?.machines ?? []) {
      if (counts.has(machine.hostId)) counts.set(machine.hostId, (counts.get(machine.hostId) ?? 0) + 1)
    }
    return counts
  }, [list])

  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        section={{ label: navigation('groups.virtualMachines') }}
        title={t('title')}
        description={t('description')}
        actions={
          <PageHeaderActionButton
            size='sm'
            icon={IconPlus}
            label={t('add')}
            onClick={() => setAdding(true)}
          />
        }
      />
      <PageContent>
        {featureEnabled ? null : (
          <Notice
            tone='info'
            title={t('featureOff.title')}
            description={t.rich('featureOff.description', {
              link: chunks => (
                <Link
                  href='/platform/features'
                  className='underline underline-offset-2'
                >
                  {chunks}
                </Link>
              )
            })}
          />
        )}
        <HostsGrid
          hosts={hosts}
          machineCounts={machineCounts}
          consoles={consoles}
          onAdd={() => setAdding(true)}
        />
      </PageContent>
      <AddHostDialog
        open={adding}
        hosts={hosts}
        onOpenChange={setAdding}
      />
    </StandardPage>
  )
}

/** The hosts list. It is reachable while the feature is off, which only drops the stream and the machine counts. */
export const HostsPageClient = (props: {
  initialHosts: VirtualMachineHost[]
  initialConsoles?: HostConsoleStates
  featureEnabled: boolean
}) => (
  <VirtualMachineEventsProvider enabled={props.featureEnabled}>
    <HostsPage {...props} />
  </VirtualMachineEventsProvider>
)
