import { useTranslations } from 'next-intl'
import { Checkbox } from '@/components/ui/checkbox'
import { Notice } from '@/components/ui/notice'

/** Asks before a container gets another image than it has now, because the name of its own means another by now. */
export const MovedImageQuestion = ({
  image,
  accepted,
  disabled,
  onAcceptedChange
}: {
  image: string
  accepted: boolean
  disabled?: boolean
  onAcceptedChange: (accepted: boolean) => void
}) => {
  const t = useTranslations('platformContainerEdit.moved')
  return (
    <Notice
      tone='warning'
      title={t('title', { image })}
      description={t('description')}
    >
      <label className='touch-control mt-1 flex w-fit cursor-pointer items-center gap-2.5 text-sm text-foreground'>
        <Checkbox
          checked={accepted}
          disabled={disabled}
          onCheckedChange={checked => onAcceptedChange(checked === true)}
        />
        {t('accept')}
      </label>
    </Notice>
  )
}
