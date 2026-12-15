import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'

export const DiscardChangesButton = ({ disabled, onClick }: { disabled?: boolean; onClick?: () => void }) => {
  const t = useTranslations('sharedUi.discardChanges')
  return (
    <Button
      type='button'
      variant='ghost'
      aria-label={t('label')}
      className='max-sm:px-2'
      disabled={disabled}
      onClick={onClick}
    >
      <span>{t.rich('visible', { wide: chunks => <span className='max-sm:hidden'>{chunks}</span> })}</span>
    </Button>
  )
}
