import { IconRobot } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Hint } from '@/components/ui/hint'

/** Marks a workflow, a schedule or a listener that an AI assistant changed last. */
export const AssistantBadge = () => {
  const t = useTranslations('workflowLimits.assistant')
  return <Badge icon={<IconRobot className='me-1 size-3.5' />}>{t('badge')}</Badge>
}

/** What the mark means, and that saving as a person lifts it. */
export const AssistantHint = ({ of }: { of: 'workflow' | 'schedule' | 'listener' | 'shortcut' }) => {
  const t = useTranslations('workflowLimits.assistant')
  return <Hint title={t('title', { of })}>{t('hint')}</Hint>
}
