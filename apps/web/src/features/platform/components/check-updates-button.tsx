'use client'

import { IconCloudSearch, IconLoader2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useUpdateCheck, type CheckedResource } from '../hooks/use-container-update-check'
import { AutomaticCheckSettings } from './automatic-check-settings'

/** Asks the registries about everything in a list, now or on a schedule. The first is disabled without `onChecked`, while the list is loading. */
export const CheckUpdatesButton = ({ resource, onChecked }: { resource: CheckedResource; onChecked?: () => void }) => {
  const t = useTranslations('platform.containers.updates')
  const { checking, check } = useUpdateCheck(resource, () => onChecked?.())
  return (
    <div className='flex items-center gap-1'>
      <Button
        type='button'
        variant='secondary'
        disabled={!onChecked || checking}
        onClick={() => void check()}
      >
        {checking ? (
          <IconLoader2 className='size-4 motion-safe:animate-spin' />
        ) : (
          <IconCloudSearch className='size-4' />
        )}
        {t(checking ? 'checking' : 'check')}
      </Button>
      <AutomaticCheckSettings />
    </div>
  )
}
