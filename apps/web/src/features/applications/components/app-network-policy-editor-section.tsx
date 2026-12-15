'use client'

import { useContext, useId, useRef, useState, type ReactNode } from 'react'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { IconEdit, IconHomeShield, IconPlus, IconShieldLock, IconWorld } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { FormLoadingContext } from '@/components/ui/form-loading-boundary'
import { Skeleton } from '@/components/ui/skeleton'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import {
  approvedDestinationsLabel,
  internetOnlyLabel,
  unrestrictedAccessLabel,
  type OutboundAccessMode
} from '@/shared/model/network/outbound-policy'
import { IpRangeBulkEditDialog } from '@/shared/ui/network/ip-range-bulk-edit-dialog'
import { IpRangeAddField, IpRangeList, IpRangeListFixedItem, IpRangeListItem } from '@/shared/ui/network/ip-range-list'
import { SettingsBlock, SettingsSection } from '@/shared/ui/settings/settings-layout'
import {
  addOutboundDestinations,
  outboundDestinationEntries,
  outboundDestinationError,
  replaceOutboundDestinations
} from './outbound-destinations'

type AppNetworkPolicyEditorSectionProps = {
  mode?: OutboundAccessMode
  onModeChange: (mode: OutboundAccessMode) => void
  destinations: string
  onDestinationsChange: (text: string) => void
  canUseInternet: boolean
  disabled?: boolean
  destinationsError?: string
}

/** A small heading for an editor shown inside another settings panel, such as the create form's Networking row. */
export const NetworkEditorHeading = ({ children }: { children: ReactNode }) => (
  <h3 className='text-sm leading-5 font-medium touch:text-base/6'>{children}</h3>
)

/**
 * One tile of a radio group that chooses how a device connects. The tile shows only its title so every tile is the
 * same height; `description` is read to assistive technology, and `NetworkOptionDescription` shows the chosen one.
 */
export const NetworkOptionCard = <Value extends string>({
  value,
  icon,
  title,
  description,
  disabled
}: {
  value: Value
  icon: ReactNode
  title: string
  description: string
  disabled?: boolean
}) => {
  const descriptionId = useId()
  return (
    <Radio.Root
      value={value}
      disabled={disabled}
      aria-describedby={descriptionId}
      className={cn(
        'group flex min-h-14 min-w-0 cursor-pointer items-center gap-3 rounded-control border border-control-border/35 bg-control/40 px-3 py-2.5 text-left transition-[background-color,border-color] duration-150 ease-out hover:border-control-border-strong/50 hover:bg-control-hover data-[checked]:border-primary/55 data-[checked]:bg-primary/8 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-55 data-[disabled]:hover:border-control-border/35 data-[disabled]:hover:bg-control/40 touch:min-h-16',
        focusRingClassName
      )}
    >
      <span
        aria-hidden='true'
        className='grid size-8 shrink-0 place-items-center rounded-control bg-surface-band text-foreground-muted transition-colors duration-150 group-data-[checked]:bg-primary/15 group-data-[checked]:text-primary [&_svg]:size-[1.125rem]'
      >
        {icon}
      </span>
      <span className='min-w-0 flex-1 text-sm leading-5 font-medium touch:text-base/6'>{title}</span>
      <span
        aria-hidden='true'
        className='grid size-4 shrink-0 place-items-center rounded-full border border-control-border-strong/65 transition-colors group-data-[checked]:border-primary'
      >
        <Radio.Indicator className='size-2 rounded-full bg-primary' />
      </span>
      <span
        id={descriptionId}
        hidden
      >
        {description}
      </span>
    </Radio.Root>
  )
}

/** What the chosen tile means, in one strip under the tiles. The tiles already describe themselves to screen readers. */
export const NetworkOptionDescription = ({ children }: { children: ReactNode }) => (
  <p
    aria-hidden='true'
    className='rounded-control bg-surface-band/45 px-3 py-2 text-xs leading-relaxed text-foreground-muted touch:text-sm/5'
  >
    {children}
  </p>
)

const destinationCount = (count: number) => (count === 1 ? '1 destination' : `${count} destinations`)

const accessDescriptions: Record<OutboundAccessMode, string> = {
  approved: 'Rebroid services and the destinations you list below.',
  internet: 'The internet, but not your local network or other private networks.',
  unrestricted: 'Any destination, including your local network.'
}

const internetDescription = (canUseInternet: boolean, description: string) =>
  canUseInternet ? description : 'Needs permission to use the internet.'

const destinationsDescriptions = {
  approved: 'An address or a CIDR range. Paste several at once, separated by commas or spaces.',
  internet:
    'Local addresses this device may still reach, such as a printer or a server. Paste several at once, separated by commas or spaces.'
} as const

export const AppNetworkPolicyEditorSection = (props: AppNetworkPolicyEditorSectionProps) => (
  <SettingsSection
    title='Network access'
    description='Choose where this device can connect. Rebroid services always stay reachable.'
  >
    <AppNetworkPolicyEditorFields {...props} />
  </SettingsSection>
)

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
  const loading = useContext(FormLoadingContext)
  const [entry, setEntry] = useState('')
  const [entryError, setEntryError] = useState<string>()
  const [editingText, setEditingText] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const entries = outboundDestinationEntries(destinations)

  const add = () => {
    const result = addOutboundDestinations(entries, entry, canUseInternet)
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
          <div
            aria-hidden='true'
            className='grid gap-2 @min-[48rem]/settings-panel:grid-cols-3'
          >
            <Skeleton className='h-14 rounded-control touch:h-16' />
            <Skeleton className='h-14 rounded-control touch:h-16' />
            <Skeleton className='h-14 rounded-control touch:h-16' />
          </div>
        ) : (
          <RadioGroup
            aria-label='Outbound access'
            value={mode}
            disabled={disabled}
            onValueChange={(value: OutboundAccessMode) => onModeChange(value)}
            className='grid gap-2 @min-[48rem]/settings-panel:grid-cols-3'
          >
            <NetworkOptionCard
              value='approved'
              icon={<IconShieldLock aria-hidden />}
              title={approvedDestinationsLabel}
              description={accessDescriptions.approved}
            />
            <NetworkOptionCard
              value='internet'
              icon={<IconHomeShield aria-hidden />}
              title={internetOnlyLabel}
              description={internetDescription(canUseInternet, accessDescriptions.internet)}
              disabled={!canUseInternet}
            />
            <NetworkOptionCard
              value='unrestricted'
              icon={<IconWorld aria-hidden />}
              title={unrestrictedAccessLabel}
              description={internetDescription(canUseInternet, accessDescriptions.unrestricted)}
              disabled={!canUseInternet}
            />
          </RadioGroup>
        )}
        {mode && !loading ? (
          <NetworkOptionDescription>
            {accessDescriptions[mode]}
            {canUseInternet
              ? null
              : ` ${internetOnlyLabel} and ${unrestrictedAccessLabel} need permission to use the internet.`}
          </NetworkOptionDescription>
        ) : null}
      </SettingsBlock>
      {mode && mode !== 'unrestricted' && !loading ? (
        <SettingsBlock className='grid gap-4'>
          <div className='flex min-w-0 items-center justify-between gap-3'>
            <h3 className='text-sm font-medium touch:text-base'>
              {mode === 'internet' ? 'Allowed local destinations' : 'Allowed destinations'}
            </h3>
            <div className='flex shrink-0 items-center gap-2'>
              <span className='text-xs text-foreground-muted tabular-nums touch:text-sm'>
                {destinationCount(entries.length)}
              </span>
              <Button
                type='button'
                variant='ghost'
                size='sm'
                disabled={disabled}
                onClick={() => setEditingText(true)}
              >
                <IconEdit aria-hidden />
                Edit as text
              </Button>
            </div>
          </div>
          <IpRangeAddField
            label='Add IPv4 destination'
            placeholder='10.20.0.0/16'
            description={destinationsDescriptions[mode]}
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
                Add
              </Button>
            }
          />
          <IpRangeList label='Allowed destinations'>
            <IpRangeListFixedItem
              title='Rebroid services'
              description='API, display service and platform defaults'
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
            title={mode === 'internet' ? 'Edit allowed local destinations' : 'Edit allowed destinations'}
            description='Saving replaces the list. Save the page to apply it.'
            entries={entries}
            validate={outboundDestinationError}
            saveLabel='Use list'
            onSave={next => {
              const result = replaceOutboundDestinations(next, canUseInternet)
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
