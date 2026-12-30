'use client'

import { useContext } from 'react'
import { IconArrowAutofitContent, IconAspectRatio } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  MobileViewerActionRows,
  mobileViewerActionRowClassName
} from '../../viewer-control-bar/mobile/mobile-viewer-action-rows'
import { IconActionButton } from './icon-action-button'
import type { DisplayFit } from '../hooks/use-display-fit'

/** Switches a display between its own size and the size of this window, while it streams. */
export const DisplayFitButton = ({ fit }: { fit: DisplayFit }) => {
  const t = useTranslations('viewer.surface')
  const mobileRow = useContext(MobileViewerActionRows)
  const Icon = fit.enabled ? IconAspectRatio : IconArrowAutofitContent
  let label = fit.enabled ? t('originalSize') : t('fitWindow')
  if (fit.held) label = t('sizeHeld')

  if (mobileRow)
    return (
      <Button
        type='button'
        variant='ghost'
        className={mobileViewerActionRowClassName}
        disabled={fit.held}
        onClick={fit.onToggle}
      >
        <Icon aria-hidden />
        {label}
      </Button>
    )
  return (
    <IconActionButton
      label={label}
      disabled={fit.held}
      onClick={fit.onToggle}
    >
      <Icon className='size-3.5' />
    </IconActionButton>
  )
}
