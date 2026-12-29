'use client'

import { IconCloudSearch, IconLoader2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useUpdateCheck, type CheckedResource } from '../hooks/use-container-update-check'

/** Asks the registries about everything in a list. Disabled without `onChecked`, while the list is loading. */
export const CheckUpdatesButton = ({ resource, onChecked }: { resource: CheckedResource; onChecked?: () => void }) => {
  const t = useTranslations('platform.containers.updates')
  const { checking, check } = useUpdateCheck(resource, () => onChecked?.())
  return (
    <Button
      type='button'
      variant='secondary'
      disabled={!onChecked || checking}
      onClick={() => void check()}
    >
      {checking ? <IconLoader2 className='size-4 motion-safe:animate-spin' /> : <IconCloudSearch className='size-4' />}
      {t(checking ? 'checking' : 'check')}
    </Button>
  )
}
