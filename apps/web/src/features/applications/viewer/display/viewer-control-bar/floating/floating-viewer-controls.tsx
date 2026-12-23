'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { FullscreenButton } from '@/features/applications/viewer/display/viewer-control-bar/controls/control-buttons'
import { useViewerControlContext } from '@/features/applications/viewer/display/viewer-control-bar/viewer-control-context'
import { FloatingToolbar } from '@/shared/ui/floating-toolbar/floating-toolbar'
import { FloatingPrimaryControls } from './floating-primary-controls'

const toolbarButtonClassName = 'size-(--viewer-chrome-height)'

export const FloatingViewerControls = ({ clipboard }: { clipboard?: ReactNode }) => {
  const t = useTranslations('viewer.controls')
  const { fullscreen, onToggleFullscreen } = useViewerControlContext()

  return (
    <FloatingToolbar
      labels={{
        toolbar: t('fullscreenControls'),
        title: t('controls'),
        move: t('moveToolbar'),
        show: t('showToolbar'),
        hide: t('hideToolbar')
      }}
      actions={
        <>
          {clipboard}
          <FullscreenButton
            className={toolbarButtonClassName}
            fullscreen={fullscreen}
            onToggleFullscreen={onToggleFullscreen}
          />
        </>
      }
    >
      <FloatingPrimaryControls buttonClassName={toolbarButtonClassName} />
    </FloatingToolbar>
  )
}
