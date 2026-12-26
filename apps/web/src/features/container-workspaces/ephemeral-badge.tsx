import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

/** Marks a container whose files go with it when it stops. */
export const EphemeralBadge = ({ id, className }: { id?: string; className?: string }) => {
  const t = useTranslations('containerWorkspaces.ephemeral')
  return (
    <Badge
      id={id}
      title={t('description')}
      className={cn('shrink-0', className)}
    >
      {t('label')}
    </Badge>
  )
}
