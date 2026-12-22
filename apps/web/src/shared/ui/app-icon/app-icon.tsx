'use client'

import { useState } from 'react'
import { cutText } from '@rebroid/core/text/cut-text'
import Image from 'next/image'
import { getHslColorFromCharCode, getHslColorFromCharCodeForeground } from '@/lib/hsl-from-text'
import { cn } from '@/lib/utils'
import { resolveAppIconUrl } from '@/shared/model/media/image-url'
import { appIconSquircleStyle } from '@/shared/ui/app-icon/app-icon-shape'

export const AppIcon = ({
  appName,
  icon,
  className
}: {
  appName: string
  icon?: string | null
  className?: string
}) => {
  const [failedIcon, setFailedIcon] = useState<string>()
  const displayIcon = icon && icon !== failedIcon ? icon : null

  return (
    <div
      className={cn(
        'relative flex aspect-square items-center justify-center overflow-hidden rounded-[24%] bg-surface-band/70 text-sm font-medium text-foreground-muted transition-all',
        className
      )}
      style={{
        ...appIconSquircleStyle,
        color: displayIcon ? undefined : getHslColorFromCharCodeForeground(appName),
        backgroundColor: displayIcon ? undefined : getHslColorFromCharCode(appName)
      }}
    >
      {displayIcon ? (
        <Image
          src={resolveAppIconUrl(displayIcon)}
          fill
          unoptimized
          alt=''
          className='object-cover'
          draggable={false}
          onError={() => setFailedIcon(displayIcon)}
        />
      ) : (
        cutText(appName, 3).toUpperCase()
      )}
    </div>
  )
}
