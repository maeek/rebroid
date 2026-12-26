'use client'

import { useContext, useRef, useState, type ReactNode } from 'react'
import { IconEdit, IconHomeShield, IconPlus, IconShieldLock, IconWorld } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ChoiceTiles, ChoiceTilesPlaceholder } from '@/components/ui/choice-tiles'
import { FormLoadingContext } from '@/components/ui/form-loading-boundary'
import { SettingsBlock } from '@/shared/ui/settings/settings-layout'
import { IpRangeBulkEditDialog } from './ip-range-bulk-edit-dialog'
import { IpRangeAddField, IpRangeList, IpRangeListItem } from './ip-range-list'
import type { OutboundAccessMode } from '@/shared/model/network/outbound-policy'

type DestinationsResult = { destinations: string[]; error?: undefined } | { destinations?: undefined; error: string }

/** Which destinations a kind of machine takes, with the messages for those it refuses. */
export type DestinationRules = {
  /** Adds what was typed or pasted. */
  add: (current: string[], input: string) => DestinationsResult
  /** What is wrong with one line of the text editor. */
  check: (entry: string) => string | undefined
  replace: (entries: readonly string[]) => DestinationsResult
  max?: number
}

export type NetworkAccessFieldsProps = {
  /** Titles the rows inside a shared panel, such as the create form's Networking row. */
  heading?: ReactNode
  mode?: OutboundAccessMode
  onModeChange: (mode: OutboundAccessMode) => void
  destinations: string[]
  onDestinationsChange: (destinations: string[]) => void
  rules: DestinationRules
  /** What "Approved destinations only" lets through. */
  approvedDescription: string
  entryDescription: Record<'approved' | 'internet', string>
  /** What stays reachable whatever the list says, as rows above it. */
  alwaysAllowed?: ReactNode
  canUseInternet?: boolean
  disabled?: boolean
  error?: string
  /** What is typed and not added yet, for a form that has to know. */
  entry?: string
  onEntryChange?: (entry: string) => void
}

const modeIcons = { approved: IconShieldLock, internet: IconHomeShield, unrestricted: IconWorld }

const modeGridClassName = '@min-[48rem]/settings-panel:grid-cols-3'

/** A small heading for an editor shown inside another settings panel, such as the create form's Networking row. */
export const NetworkEditorHeading = ({ children }: { children: ReactNode }) => (
  <h3 className='text-sm leading-5 font-medium touch:text-base/6'>{children}</h3>
)

/** The rows of the network access editor, for a settings panel: the access mode and the destinations it lets through. */
export const NetworkAccessFields = ({
  heading,
  mode,
  onModeChange,
  destinations,
  onDestinationsChange,
  rules,
  approvedDescription,
  entryDescription,
  alwaysAllowed,
  canUseInternet = true,
  disabled,
  error,
  entry: givenEntry,
  onEntryChange
}: NetworkAccessFieldsProps) => {
  const t = useTranslations('sharedUi.networkAccess')
  const loading = useContext(FormLoadingContext)
  const modes = (['approved', 'internet', 'unrestricted'] as const).map(value => {
    const Icon = modeIcons[value]
    const allowed = value === 'approved' || canUseInternet
    const description = value === 'approved' ? approvedDescription : t(`modeDescription.${value}`)
    return {
      value,
      title: t(`mode.${value}`),
      detail: allowed ? description : t('needsInternet'),
      leading: <Icon />,
      disabled: !allowed
    }
  })
  const [ownEntry, setOwnEntry] = useState('')
  const entry = givenEntry ?? ownEntry
  const setEntry = onEntryChange ?? setOwnEntry
  const [refusal, setRefusal] = useState<{ entry: string; error: string }>()
  // Changing or discarding the refused text takes the refusal with it.
  const entryError = refusal?.entry === entry ? refusal.error : undefined
  const [editingText, setEditingText] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const add = () => {
    const result = rules.add(destinations, entry)
    if (!result.destinations) {
      setRefusal({ entry, error: result.error })
      return
    }
    onDestinationsChange(result.destinations)
    setEntry('')
    setRefusal(undefined)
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
                {t('count', { count: destinations.length })}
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
            description={entryDescription[mode]}
            inputRef={input}
            value={entry}
            error={entryError ?? error}
            disabled={disabled}
            onValueChange={value => {
              setEntry(value)
              setRefusal(undefined)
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
          {alwaysAllowed || destinations.length > 0 ? (
            <IpRangeList label={t('allowed')}>
              {alwaysAllowed}
              {destinations.map(cidr => (
                <IpRangeListItem
                  key={cidr}
                  cidr={cidr}
                  disabled={disabled}
                  onRemove={() => {
                    onDestinationsChange(destinations.filter(item => item !== cidr))
                    // The row and its button go away, so keep keyboard focus in the editor.
                    input.current?.focus()
                  }}
                />
              ))}
            </IpRangeList>
          ) : null}
          <IpRangeBulkEditDialog
            open={editingText}
            title={mode === 'internet' ? t('editLocalTitle') : t('editTitle')}
            description={t('editDescription')}
            entries={destinations}
            maxEntries={rules.max}
            validate={rules.check}
            saveLabel={t('useList')}
            onSave={next => {
              const result = rules.replace(next)
              if (!result.destinations) return Promise.resolve(result.error)
              onDestinationsChange(result.destinations)
              setRefusal(undefined)
              return Promise.resolve(undefined)
            }}
            onOpenChange={setEditingText}
          />
        </SettingsBlock>
      ) : null}
    </>
  )
}
