'use client'

import { IconCloudSearch, IconLoader2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ControlGroup, ControlGroupDivider } from '@/components/ui/control-group'
import { useUpdateCheck, type CheckedResource } from '../hooks/use-container-update-check'
import { AutomaticCheckSettings } from './automatic-check-settings'

/** Asks the registries about everything in a list, now or on a schedule. */
export const CheckUpdatesButton = ({ resource, onChecked }: { resource: CheckedResource; onChecked: () => void }) => {
  const t = useTranslations('platform.containers.updates')
  const { checking, check } = useUpdateCheck(resource, onChecked)
  return (
    <ControlGroup>
      <Button
        type='button'
        variant='ghost'
        disabled={checking}
        onClick={() => void check()}
      >
        {checking ? (
          <IconLoader2 className='size-4 motion-safe:animate-spin' />
        ) : (
          <IconCloudSearch className='size-4' />
        )}
        {t(checking ? 'checking' : 'check')}
      </Button>
      <ControlGroupDivider />
      <AutomaticCheckSettings />
    </ControlGroup>
  )
}
