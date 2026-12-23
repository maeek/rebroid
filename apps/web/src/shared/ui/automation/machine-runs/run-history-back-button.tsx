import type { ComponentProps } from 'react'
import { IconArrowLeft } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'

/** Returns from a run's details to the machine's run history. */
export const RunHistoryBackButton = (
  props: Omit<ComponentProps<typeof Button>, 'children' | 'variant' | 'size' | 'className'>
) => {
  const t = useTranslations('sharedUi.machineRuns')
  return (
    <Button
      variant='ghost'
      size='sm'
      className='justify-self-start'
      {...props}
    >
      <IconArrowLeft />
      {t('history.title')}
    </Button>
  )
}
