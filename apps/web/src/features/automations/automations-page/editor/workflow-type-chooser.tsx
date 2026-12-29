import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { machineTypeWord } from '@/shared/model/workflows/workflow-machine'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { MachineKindCards } from '@/shared/ui/machine-kind-cards'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

/** Asks what a new workflow runs on. Each card opens the editor for that type. */
export const WorkflowTypeChooser = ({
  types,
  loading = false
}: {
  types: readonly WorkflowMachineType[]
  loading?: boolean
}) => {
  const t = useTranslations('automationEditor.chooseType')
  const typeText = useTranslations('sharedUi.machineType')
  return (
    <StandardPage>
      <PageHeader page='/automations/workflows/new' />
      <PageContent>
        <Section
          surface='plain'
          title={t('title')}
          description={t('description')}
        >
          <MachineKindCards
            label={t('title')}
            loading={loading}
            cards={types.map(type => ({
              kind: type,
              title: typeText('name', { type: machineTypeWord(type) }),
              description: typeText('description', { type: machineTypeWord(type) }),
              href: withQuery(pagePath('/automations/workflows/new'), { type })
            }))}
          />
        </Section>
      </PageContent>
    </StandardPage>
  )
}
