'use client'

import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { DetailFields, loadingDetailFields } from '@/shared/ui/detail-fields'
import { CodePanelSkeleton, LinesSkeleton, TableSkeleton, TitleSkeleton } from '../loading/vm-skeletons'
import type { VirtualMachineView } from '@/shared/model/machines/virtual-machine-links'

/** The overview's identity panel: four big figures, then the identity fields. */
const MachineOverviewFactsSkeleton = ({ fields = 8 }: { fields?: number }) => (
  <div className='@container grid min-w-0 gap-4'>
    <div className='grid grid-cols-2 gap-4 @min-[34rem]:grid-cols-4'>
      {Array.from({ length: 4 }, (_, index) => (
        <div
          key={index}
          className='grid gap-2'
        >
          <Skeleton className='h-3 w-16' />
          <Skeleton className='h-7 w-12' />
        </div>
      ))}
    </div>
    <div className='grid grid-cols-2 gap-x-5 gap-y-4 border-t border-surface-border/45 pt-4 @min-[40rem]:grid-cols-4'>
      {Array.from({ length: fields }, (_, index) => (
        <div
          key={index}
          className='grid gap-2'
        >
          <Skeleton className='h-3 w-20' />
          <Skeleton className='h-4 w-3/4' />
        </div>
      ))}
    </div>
  </div>
)

const OverviewSkeleton = ({ technical }: { technical: boolean }) => (
  <>
    <Section
      surface='panel'
      title={<TitleSkeleton width='w-24' />}
      actions={<Skeleton className='h-8 w-32' />}
    >
      <MachineOverviewFactsSkeleton />
    </Section>
    <Section
      surface='panel'
      title={<TitleSkeleton width='w-28' />}
      contentClassName='gap-3'
    >
      <Skeleton className='h-3.5 w-28' />
      <div className='grid min-w-0 gap-3 md:grid-cols-2'>
        {Array.from({ length: 4 }, (_, index) => (
          <div
            key={index}
            className='grid h-44 content-between rounded-panel border border-surface-border/60 p-4'
          >
            <div className='flex items-start justify-between gap-3'>
              <Skeleton className='h-3.5 w-14' />
              <Skeleton className='h-6 w-20' />
            </div>
            <Skeleton className='h-3 w-40 max-w-full' />
          </div>
        ))}
      </div>
    </Section>
    {technical ? (
      <Section
        surface='panel'
        title={<TitleSkeleton width='w-36' />}
      />
    ) : null}
  </>
)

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

const HealthSkeleton = () => (
  <>
    <Section
      surface='panel'
      title={<TitleSkeleton width='w-20' />}
    >
      <LinesSkeleton widths={['w-80 max-w-full']} />
      <div className='flex items-start gap-3'>
        <Skeleton className='size-5 shrink-0 rounded-full' />
        <LinesSkeleton widths={['w-40', 'w-64 max-w-full']} />
      </div>
    </Section>
    <div className='grid gap-4 md:grid-cols-2'>
      {[0, 1].map(index => (
        <Section
          key={index}
          surface='panel'
          title={<TitleSkeleton width='w-20' />}
        >
          <LinesSkeleton widths={['w-full', 'w-2/3']} />
          <Skeleton className='h-24' />
        </Section>
      ))}
    </div>
  </>
)

const SnapshotsSkeleton = () => (
  <Section
    surface='panel'
    title={<TitleSkeleton width='w-24' />}
    description={
      <Skeleton
        as='span'
        className='block h-3.5 w-80 max-w-full'
      />
    }
  >
    <Skeleton className='h-8 w-36' />
    <div className='grid gap-2'>
      {[0, 1, 2].map(index => (
        <div
          key={index}
          className='flex items-center gap-3'
        >
          <Skeleton className='size-3 shrink-0 rounded-full' />
          <Skeleton className='h-4 w-40' />
          <Skeleton className='ml-auto h-3.5 w-24' />
        </div>
      ))}
    </div>
  </Section>
)

const RecoverySkeleton = () => (
  <>
    <div className='grid gap-2 px-1'>
      <Skeleton className='h-4 w-36' />
      <Skeleton className='h-3 w-64 max-w-full' />
    </div>
    <Section
      surface='panel'
      title={<TitleSkeleton width='w-36' />}
    >
      <Skeleton className='h-3.5 w-72 max-w-full' />
      <div className='flex gap-2'>
        <Skeleton className='h-8 w-20' />
        <Skeleton className='h-8 w-28' />
      </div>
    </Section>
    <Section
      surface='panel'
      title={<TitleSkeleton width='w-24' />}
      actions={<Skeleton className='h-8 w-24' />}
    >
      <LinesSkeleton widths={['w-72 max-w-full', 'w-56 max-w-full']} />
      <Skeleton className='h-24' />
    </Section>
  </>
)

const ConsoleSkeleton = ({ player }: { player: boolean }) => (
  <>
    {player ? <Skeleton className='aspect-video max-h-[60vh] w-full rounded-panel' /> : null}
    <Section
      surface='panel'
      title={<TitleSkeleton width='w-24' />}
    >
      <DetailFields
        loading
        fields={loadingDetailFields(4)}
      />
    </Section>
  </>
)

/**
 * The skeleton of one machine section, shaped like the section it stands in for. `administration` marks the
 * administration page, whose overview adds the technical details and whose console section carries its own player.
 */
export const MachineViewSkeleton = ({
  view,
  administration = false,
  editableXml = administration
}: {
  view: VirtualMachineView
  administration?: boolean
  /** XML opens in the hardware editor for those who may edit it. */
  editableXml?: boolean
}) => {
  if (view === 'devices' || (view === 'xml' && editableXml)) return <MachineHardwareSkeleton />
  if (view === 'xml') return <CodePanelSkeleton />
  if (view === 'health') return <HealthSkeleton />
  if (view === 'snapshots') return <SnapshotsSkeleton />
  if (view === 'recovery') return <RecoverySkeleton />
  if (view === 'console') return <ConsoleSkeleton player={administration} />
  if (view === 'activity') return <TableSkeleton />
  return <OverviewSkeleton technical={administration} />
}
