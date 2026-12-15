import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { editorSectionClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'

export const WorkflowRunSummaryPanel = ({
  fields,
  loading,
  compact
}: {
  fields: DetailField[]
  loading?: boolean
  compact?: boolean
}) => {
  const t = useTranslations('sharedUi.runSummary')
  return (
    <Section
      surface='plain'
      title={t('title')}
      headingSpacing={compact ? 'compact' : 'default'}
      className={cn(editorSectionClassName, compact && 'p-4')}
    >
      <DetailFields
        fields={fields}
        loading={loading}
        compact={compact}
      />
    </Section>
  )
}
