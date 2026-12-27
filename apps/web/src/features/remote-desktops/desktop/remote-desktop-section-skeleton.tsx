'use client'

import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { DetailFields, loadingDetailFields } from '@/shared/ui/detail-fields'
import { MachineFilesLoading } from '@/shared/ui/machine-files/machine-files-loading'
import type { RemoteDesktopView } from '@/shared/model/machines/remote-desktop'

const placeholders = loadingDetailFields(5).map((field, index) => ({ ...field, fullWidth: index === 4 }))

export const RemoteDesktopSectionSkeleton = ({ view }: { view: RemoteDesktopView }) => {
  const t = useTranslations('remoteDesktops.page.details')
  if (view === 'files') return <MachineFilesLoading />
  return (
    <Section
      surface='panel'
      title={t('title')}
    >
      <DetailFields
        fields={placeholders}
        loading
      />
    </Section>
  )
}
