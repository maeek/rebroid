'use client'

import {
  IconActivity,
  IconAdjustments,
  IconBrandAndroid,
  IconDevices,
  IconDevicesPc,
  IconFile,
  IconFolder,
  IconLayoutDashboard,
  IconNetwork,
  IconPlugConnected,
  IconSection,
  IconStethoscope,
  IconUser
} from '@tabler/icons-react'
import { GradientSparklesIcon } from '@/components/icons/gradient-sparkles-icon'
import { cn } from '@/lib/utils'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import { AppIcon } from '@/shared/ui/app-icon/app-icon'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import {
  searchCategoryForArea,
  type LocalSearchItem,
  type SearchCategory,
  type SearchScope
} from '@/shared/ui/workspace-search/search-context'

const icons: Readonly<Partial<Record<SearchCategory, NonNullable<LocalSearchItem['Icon']>>>> = {
  devices: IconDevices,
  virtualMachines: resourceIcons.virtualMachine,
  overview: IconLayoutDashboard,
  workflows: resourceIcons.workflow,
  aiAgent: GradientSparklesIcon,
  files: IconFolder,
  activity: IconActivity,
  configuration: IconAdjustments,
  diagnostics: IconStethoscope,
  network: IconNetwork,
  connection: IconPlugConnected,
  profiles: IconUser,
  apkLibrary: resourceIcons.apk,
  schedules: resourceIcons.schedule,
  runs: resourceIcons.run,
  runHistory: resourceIcons.run,
  containers: resourceIcons.container,
  containerWorkspaces: resourceIcons.workspace,
  remoteDesktops: IconDevicesPc,
  images: resourceIcons.image,
  networks: resourceIcons.network,
  users: resourceIcons.user,
  volumes: resourceIcons.volume,
  groups: resourceIcons.group
}

export function SearchResultArtwork({
  item,
  scope
}: {
  item: LocalSearchItem
  /** The page scope the result was found in; results from elsewhere have none. */
  scope?: Pick<SearchScope, 'label' | 'category'>
}) {
  const { artwork } = item
  const pageSection = item.navigation === 'section'
  const category = pageSection
    ? item.category
    : (item.category ?? (item.area ? searchCategoryForArea(item.area) : undefined) ?? scope?.category)
  const categoryIcon = category ? icons[category] : undefined
  const RowIcon = item.Icon ?? categoryIcon ?? (pageSection ? IconSection : IconFile)
  const isApk = artwork?.kind === 'apk'
  const Icon = isApk ? IconBrandAndroid : RowIcon
  if (artwork?.kind === 'device') return <ExternalDeviceArtwork className='size-8' />
  if (artwork?.kind === 'machine') {
    return (
      <MachineIconTile
        icon={artwork.icon}
        name={item.title}
        color={artwork.color}
        className='size-8 shrink-0 rounded-control'
      />
    )
  }
  if (artwork?.kind === 'container') {
    return (
      <WorkspaceIconTile
        imageId={artwork.imageId}
        name={item.title}
        color={artwork.color}
        className='size-8'
        glyphClassName='size-4.5'
      />
    )
  }
  if (artwork?.kind === 'app') {
    return (
      <span
        aria-hidden='true'
        className='shrink-0'
      >
        <AppIcon
          appName={item.title}
          icon={artwork.src}
          className='size-8 text-3xs transition-none'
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
      <Icon className='size-[1.125rem]' />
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
