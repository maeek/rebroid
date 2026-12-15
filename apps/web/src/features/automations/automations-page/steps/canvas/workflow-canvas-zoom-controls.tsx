'use client'

import { type CSSProperties } from 'react'
import { IconFocusCentered, IconZoomIn, IconZoomOut, type Icon } from '@tabler/icons-react'
import { Panel, useReactFlow } from '@xyflow/react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'

export const ZoomControls = ({ onFit, style }: { onFit: () => void; style?: CSSProperties }) => {
  const t = useTranslations('automationSteps.canvas')
  const { zoomIn, zoomOut } = useReactFlow()
  const controls: [label: string, icon: Icon, run: () => void][] = [
    [t('zoomIn'), IconZoomIn, () => void zoomIn({ duration: 150 })],
    [t('zoomOut'), IconZoomOut, () => void zoomOut({ duration: 150 })],
    [t('fitToView'), IconFocusCentered, onFit]
  ]
  return (
    <Panel
      position='bottom-left'
      style={style}
      // Phones zoom with a pinch and fit from the editor bar.
      className='!m-0 flex gap-0.5 rounded-panel bg-surface-navigation p-1 max-lg:hidden'
    >
      {controls.map(([label, ControlIcon, run]) => (
        <Button
          key={label}
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label={label}
          title={label}
          onClick={run}
        >
          <ControlIcon className='size-4' />
        </Button>
      ))}
    </Panel>
  )
}
