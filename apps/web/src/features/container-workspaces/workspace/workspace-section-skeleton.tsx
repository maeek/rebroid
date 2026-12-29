'use client'

import { workspaceDownloadsFolder } from '@rebroid/core/contracts/container-workspace-values'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { MachineWorkflowsLoading } from '@/shared/ui/automation/machine-runs/machine-workflows-loading'
import { DetailFields, loadingDetailFields } from '@/shared/ui/detail-fields'
import { MachineFilesLoading } from '@/shared/ui/machine-files/machine-files-loading'
import type { ContainerWorkspaceView } from '@/shared/model/machines/container-workspace'

const placeholders = loadingDetailFields(8).map((field, index) => ({ ...field, fullWidth: index > 5 }))

export const WorkspaceSectionSkeleton = ({ view }: { view: ContainerWorkspaceView }) => {
  const t = useTranslations('containerWorkspaces.page.details')
  if (view === 'files') return <MachineFilesLoading start={workspaceDownloadsFolder} />
  if (view === 'workflows') return <MachineWorkflowsLoading />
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
