'use client'

import { useContext, useRef, useState, type ReactNode } from 'react'
import { IconEdit, IconHomeShield, IconPlus, IconShieldLock, IconWorld } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ChoiceTiles, ChoiceTilesPlaceholder } from '@/components/ui/choice-tiles'
import { FormLoadingContext } from '@/components/ui/form-loading-boundary'
import { IpRangeBulkEditDialog } from '@/shared/ui/network/ip-range-bulk-edit-dialog'
import { IpRangeAddField, IpRangeList, IpRangeListFixedItem, IpRangeListItem } from '@/shared/ui/network/ip-range-list'
import { SettingsBlock, SettingsSection } from '@/shared/ui/settings/settings-layout'
import {
  addOutboundDestinations,
  outboundDestinationEntries,
  outboundDestinationError,
  replaceOutboundDestinations
} from './outbound-destinations'
import type { OutboundAccessMode } from '@/shared/model/network/outbound-policy'

type AppNetworkPolicyEditorSectionProps = {
  mode?: OutboundAccessMode
  onModeChange: (mode: OutboundAccessMode) => void
  destinations: string
  onDestinationsChange: (text: string) => void
  canUseInternet: boolean
  disabled?: boolean
  destinationsError?: string
}

const modeIcons = { approved: IconShieldLock, internet: IconHomeShield, unrestricted: IconWorld }

const modeGridClassName = '@min-[48rem]/settings-panel:grid-cols-3'

/** A small heading for an editor shown inside another settings panel, such as the create form's Networking row. */
export const NetworkEditorHeading = ({ children }: { children: ReactNode }) => (
  <h3 className='text-sm leading-5 font-medium touch:text-base/6'>{children}</h3>
)

export const AppNetworkPolicyEditorSection = (props: AppNetworkPolicyEditorSectionProps) => {
  const t = useTranslations('applications.components.networkPolicy')
  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
    >
      <AppNetworkPolicyEditorFields {...props} />
    </SettingsSection>
  )
}

/** The rows of the network access editor, for a settings panel. `heading` titles them inside a shared panel. */
export const AppNetworkPolicyEditorFields = ({
  heading,
  mode,
  onModeChange,
  destinations,
  onDestinationsChange,
  canUseInternet,
  disabled,
  destinationsError
}: AppNetworkPolicyEditorSectionProps & { heading?: ReactNode }) => {
  const t = useTranslations('applications.components.networkPolicy')
  const tDestinations = useTranslations('applications.components.outboundDestinations')
  const loading = useContext(FormLoadingContext)
  const modes = (['approved', 'internet', 'unrestricted'] as const).map(value => {
    const Icon = modeIcons[value]
    const allowed = value === 'approved' || canUseInternet
    return {
      value,
      title: t(`mode.${value}`),
      detail: allowed ? t(`modeDescription.${value}`) : t('needsInternet'),
      leading: <Icon />,
      disabled: !allowed
    }
  })
  const [entry, setEntry] = useState('')
  const [entryError, setEntryError] = useState<string>()
  const [editingText, setEditingText] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const entries = outboundDestinationEntries(destinations)

  const add = () => {
    const result = addOutboundDestinations(entries, entry, canUseInternet, tDestinations)
    if (!result.destinations) {
      setEntryError(result.error)
      return
    }
    onDestinationsChange(result.destinations.join('\n'))
    setEntry('')
    setEntryError(undefined)
  }

  return (
    <>
      <SettingsBlock className='grid gap-2'>
        {heading ? <NetworkEditorHeading>{heading}</NetworkEditorHeading> : null}
        {loading ? (
          <ChoiceTilesPlaceholder
            options={modes}
            className={modeGridClassName}
          />
        ) : (
          <ChoiceTiles
            label={t('outboundAccess')}
            value={mode}
            disabled={disabled}
            onValueChange={onModeChange}
            options={modes}
            className={modeGridClassName}
          />
        )}
      </SettingsBlock>
      {mode && mode !== 'unrestricted' && !loading ? (
        <SettingsBlock className='grid gap-4'>
          <div className='flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1'>
            <h3 className='text-sm font-medium touch:text-base'>
              {mode === 'internet' ? t('allowedLocal') : t('allowed')}
            </h3>
            <div className='flex shrink-0 items-center gap-2'>
              <span className='text-xs text-foreground-muted tabular-nums touch:text-sm'>
                {t('count', { count: entries.length })}
              </span>
              <Button
                type='button'
                variant='ghost'
                size='sm'
                disabled={disabled}
                onClick={() => setEditingText(true)}
              >
                <IconEdit aria-hidden />
                {t('editAsText')}
              </Button>
            </div>
          </div>
          <IpRangeAddField
            label={t('addLabel')}
            placeholder='10.20.0.0/16'
            description={t(`entryDescription.${mode}`)}
            inputRef={input}
            value={entry}
            error={entryError ?? destinationsError}
            disabled={disabled}
            onValueChange={value => {
              setEntry(value)
              setEntryError(undefined)
            }}
            onAdd={add}
            action={
              <Button
                type='button'
                variant='outline'
                disabled={disabled}
                onClick={add}
              >
                <IconPlus aria-hidden />
                {t('add')}
              </Button>
            }
          />
          <IpRangeList label={t('allowed')}>
            <IpRangeListFixedItem
              title={t('rebroidServices')}
              description={t('rebroidServicesDescription')}
            />
            {entries.map(cidr => (
              <IpRangeListItem
                key={cidr}
                cidr={cidr}
                disabled={disabled}
                onRemove={() => {
                  onDestinationsChange(entries.filter(item => item !== cidr).join('\n'))
                  // The row and its button go away, so keep keyboard focus in the editor.
                  input.current?.focus()
                }}
              />
            ))}
          </IpRangeList>
          <IpRangeBulkEditDialog
            open={editingText}
            title={mode === 'internet' ? t('editLocalTitle') : t('editTitle')}
            description={t('editDescription')}
            entries={entries}
            validate={value => outboundDestinationError(value, tDestinations)}
            saveLabel={t('useList')}
            onSave={next => {
              const result = replaceOutboundDestinations(next, canUseInternet, tDestinations)
              if (!result.destinations) return Promise.resolve(result.error)
              onDestinationsChange(result.destinations.join('\n'))
              setEntryError(undefined)
              return Promise.resolve(undefined)
            }}
            onOpenChange={setEditingText}
          />
        </SettingsBlock>
      ) : null}
    </>
  )
}
