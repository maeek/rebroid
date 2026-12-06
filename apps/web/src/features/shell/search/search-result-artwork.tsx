'use client'

import {
  IconActivity,
  IconAdjustments,
  IconBox,
  IconBrandAndroid,
  IconBrandDocker,
  IconCalendarTime,
  IconDevices,
  IconFile,
  IconFolder,
  IconHistory,
  IconLayoutDashboard,
  IconNetwork,
  IconPlugConnected,
  IconRobot,
  IconSection,
  IconStethoscope,
  IconUser,
  IconUsers
} from '@tabler/icons-react'
import { GradientSparklesIcon } from '@/components/icons/gradient-sparkles-icon'
import { cn } from '@/lib/utils'
import { AppIcon } from '@/shared/ui/app-icon/app-icon'
import { getHslColorFromCharCode, getHslColorFromCharCodeForeground } from '@/utils/hsl-from-text'
import type { LocalSearchItem } from '@/shared/ui/workspace-search/search-context'

const icons: Readonly<Record<string, NonNullable<LocalSearchItem['Icon']>>> = {
  Devices: IconDevices,
  Overview: IconLayoutDashboard,
  Workflows: IconRobot,
  'AI agent': GradientSparklesIcon,
  Files: IconFolder,
  Activity: IconActivity,
  Configuration: IconAdjustments,
  Diagnostics: IconStethoscope,
  Network: IconNetwork,
  Connection: IconPlugConnected,
  Profiles: IconUser,
  'APK library': IconBox,
  Schedules: IconCalendarTime,
  Runs: IconHistory,
  'Run history': IconHistory,
  Containers: IconBox,
  Images: IconBrandDocker,
  Networks: IconNetwork,
  Users: IconUsers,
  Groups: IconUsers
}

export function SearchResultArtwork({ item, scope }: { item: LocalSearchItem; scope?: string }) {
  const { artwork } = item
  const pageSection = item.navigation === 'section'
  const category = pageSection ? item.title : (item.area ?? scope ?? '')
  const categoryIcon = Object.hasOwn(icons, category) ? icons[category] : undefined
  const RowIcon = item.Icon ?? categoryIcon ?? (pageSection ? IconSection : IconFile)
  const isApk = artwork?.kind === 'apk'
  const isDevice = artwork?.kind === 'device'
  const Icon = isApk ? IconBrandAndroid : RowIcon
  if (artwork?.kind === 'app') {
    return (
      <span
        aria-hidden='true'
        className='shrink-0'
      >
        <AppIcon
          appName={item.title}
          icon={artwork.src}
          className='size-8 text-[10px] transition-none'
        />
      </span>
    )
  }
  const src = isApk ? artwork.src : null

  return (
    <span
      aria-hidden='true'
      className={cn(
        'relative grid size-8 shrink-0 place-items-center overflow-hidden rounded-control',
        scope ? 'bg-primary/8 text-primary' : 'bg-surface-band text-foreground-muted',
        isApk && 'bg-success/10 text-success'
      )}
    >
      {isDevice ? (
        <span className="grid h-7 aspect-[384/812] place-items-center bg-[url('/illustrations/device-frame.webp')] bg-contain bg-center bg-no-repeat">
          <span
            className='grid h-[83%] w-[82%] place-items-center rounded-[2px]'
            style={{
              backgroundColor: getHslColorFromCharCode(item.title, '58%', '74%'),
              color: getHslColorFromCharCodeForeground(item.title)
            }}
          >
            <IconBrandAndroid className='size-2' />
          </span>
        </span>
      ) : (
        <Icon className='size-[1.125rem]' />
      )}
      {src && (
        <img
          key={src}
          src={src}
          alt=''
          width={32}
          height={32}
          decoding='async'
          fetchPriority='low'
          onError={event => {
            event.currentTarget.hidden = true
          }}
          className='absolute inset-0 size-full bg-surface-band object-contain'
        />
      )}
    </span>
  )
}
