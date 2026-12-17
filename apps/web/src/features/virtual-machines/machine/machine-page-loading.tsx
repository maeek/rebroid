'use client'

import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { DetailFields, loadingDetailFields } from '@/shared/ui/detail-fields'
import { MachineLayout } from './machine-layout'

/** The machine page's frame with skeletons for the console and the overview. */
export const MachinePageLoading = () => (
  <MachineLayout
    loading
    views={[]}
    view='overview'
    viewer={<Skeleton className='aspect-video max-h-[60vh] w-full rounded-panel' />}
  >
    <Section surface='panel'>
      <DetailFields
        loading
        fields={loadingDetailFields(8)}
      />
    </Section>
  </MachineLayout>
)
