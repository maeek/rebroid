'use client'

import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { MachineWorkflowsLoading } from '@/shared/ui/automation/machine-runs/machine-workflows-loading'
import { DetailFields, loadingDetailFields } from '@/shared/ui/detail-fields'
import { MachineFilesLoading } from '@/shared/ui/machine-files/machine-files-loading'
import { OverviewFactsLoading } from '@/shared/ui/overview-facts'
import { CodePanelSkeleton, TableSkeleton, TitleSkeleton } from '../loading/vm-skeletons'
import { MachineHealthLoading } from './health/machine-health-section'
import { MachinePlatformSection } from './machine-platform-sections'
import { MachineRecoveryLoading } from './recovery/machine-recovery-section'
import { MachineSnapshotsLoading } from './recovery/machine-snapshots-section'
import type { VirtualMachineView } from '@/shared/model/machines/virtual-machine-links'

/** The closed technical details, whose facts are not read yet. */
export const TechnicalDetailsLoading = () => (
  <MachinePlatformSection
    facts={null}
    identityFields={[]}
  />
)

/** For a machine that no list of this browser has. Whether it runs, and so has usage to show, is not known either. */
const OverviewSkeleton = ({ technical }: { technical: boolean }) => {
  const t = useTranslations('virtualMachines.machine.overview')
  return (
    <>
      <Section
        surface='panel'
        title={t('title')}
        actions={<Skeleton className='h-8 w-32' />}
      >
        <OverviewFactsLoading metrics={4} />
      </Section>
      {technical ? <TechnicalDetailsLoading /> : null}
    </>
  )
}

/** The hardware workspace: its toolbar, then a heading and the settings under it. */
const MachineHardwareSkeleton = () => (
  <div
    aria-hidden='true'
    className='grid gap-4'
  >
    <div className='flex items-center justify-between gap-3'>
      <Skeleton className='h-9 w-40' />
      <Skeleton className='h-9 w-28' />
    </div>
    <Skeleton className='h-3.5 w-36' />
    <Skeleton className='mt-2 h-6 w-32' />
    <div className='grid gap-3 rounded-panel bg-surface p-4'>
      <Skeleton className='h-4 w-28' />
      <Skeleton className='h-3 w-64 max-w-full' />
      <div className='grid max-w-md grid-cols-8 gap-1.5'>
        {Array.from({ length: 16 }, (_, index) => (
          <Skeleton
            key={index}
            className='aspect-square'
          />
        ))}
      </div>
    </div>
    <div className='grid gap-3 rounded-panel bg-surface p-4'>
      <Skeleton className='h-4 w-24' />
      <Skeleton className='h-3 w-48 max-w-full' />
      <Skeleton className='h-9 w-32' />
    </div>
  </div>
)

const ConsoleSkeleton = () => (
  <Section
    surface='panel'
    title={<TitleSkeleton width='w-24' />}
  >
    <DetailFields
      loading
      fields={loadingDetailFields(4)}
    />
  </Section>
)

/**
 * The skeleton of one machine section, shaped like the section it stands in for. Administrators edit the XML in the
 * hardware editor, and their overview adds the technical details.
 */
export const MachineViewSkeleton = ({
  view,
  administration = false
}: {
  view: VirtualMachineView
  administration?: boolean
}) => {
  if (view === 'hardware' || (view === 'xml' && administration)) return <MachineHardwareSkeleton />
  if (view === 'xml') return <CodePanelSkeleton />
  if (view === 'files') return <MachineFilesLoading />
  if (view === 'health') return <MachineHealthLoading />
  if (view === 'snapshots') return <MachineSnapshotsLoading />
  if (view === 'workflows') return <MachineWorkflowsLoading />
  if (view === 'recovery') return <MachineRecoveryLoading backups={administration} />
  if (view === 'console') return <ConsoleSkeleton />
  if (view === 'activity') return <TableSkeleton />
  return <OverviewSkeleton technical={administration} />
}
