import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { isAndroidWorkflow } from '@/shared/model/workflows/workflow-machine'

/** Says why a schedule, webhook or shortcut cannot use a workflow that only virtual machines can run. */
export function DevicesOnlyNotice({ workflow }: { workflow?: Parameters<typeof isAndroidWorkflow>[0] }) {
  const t = useTranslations('sharedUi.devicesOnly')
  if (!workflow || isAndroidWorkflow(workflow)) return null
  return (
    <Notice
      tone='warning'
      title={t('title')}
      description={t('description')}
    />
  )
}
