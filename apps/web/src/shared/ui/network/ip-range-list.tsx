'use client'

import { useId, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { IconCircleDot, IconLock, IconNetwork, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FieldValidation } from '@/components/ui/field-validation'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { ipv4RangeSize } from '@/shared/model/network/ipv4-range'

const rowClassName = 'flex min-h-12 min-w-0 items-center gap-3 rounded-control px-3 py-2 touch:min-h-14'
const glyphClassName = 'grid size-8 shrink-0 place-items-center rounded-control [&_svg]:size-4'

/** Allowed IPv4 ranges, one row each. */
export const IpRangeList = ({ label, children }: { label: string; children: ReactNode }) => (
  <ul
    aria-label={label}
    className='grid gap-1.5'
  >
    {children}
  </ul>
)

/** One allowed range or `address:port` endpoint: the address, its prefix and how many addresses it covers. */
export const IpRangeListItem = ({
  cidr,
  disabled,
  onRemove
}: {
  cidr: string
  disabled?: boolean
  onRemove?: (trigger: HTMLButtonElement) => void
}) => {
  const t = useTranslations('sharedUi.network')
  const rangeT = useTranslations('sharedModel.ipv4Range')
  const match = /^([^/:]+):(\d+)$/.exec(cidr)
  const endpoint = match ? { host: match[1], port: match[2] } : undefined
  const [address, prefix] = endpoint ? [endpoint.host] : cidr.split('/')
  const single = !prefix || prefix === '32'
  const range = endpoint ? undefined : ipv4RangeSize(cidr)
  let size: string | undefined
  if (endpoint) size = t('singleAddressPort', { port: endpoint.port })
  else if (range?.kind === 'count') size = rangeT('count', { count: range.count })
  else if (range) size = rangeT(range.kind)
  return (
    <li className={cn(rowClassName, 'bg-control/60 oled:bg-surface-floating-control')}>
      <span
        aria-hidden='true'
        className={cn(glyphClassName, 'bg-primary/12 text-primary')}
      >
        {single ? <IconCircleDot /> : <IconNetwork />}
      </span>
      <span className='grid min-w-0 flex-1 gap-0.5'>
        <code
          translate='no'
          className='min-w-0 font-mono text-sm leading-5 tabular-nums [overflow-wrap:anywhere]'
        >
          {address}
          {prefix ? <span className='text-foreground-muted'>{`/${prefix}`}</span> : null}
          {endpoint ? <span className='text-foreground-muted'>{`:${endpoint.port}`}</span> : null}
        </code>
        <span className='text-xs leading-4 text-foreground-muted touch:text-sm/5'>{size}</span>
      </span>
      {onRemove ? (
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label={t('remove', { range: cidr })}
          className='text-foreground-muted hover:text-foreground'
          disabled={disabled}
          onClick={event => onRemove(event.currentTarget)}
        >
          <IconX aria-hidden />
        </Button>
      ) : null}
    </li>
  )
}

/** A destination that is always allowed and cannot be removed here. */
export const IpRangeListFixedItem = ({ title, description }: { title: ReactNode; description: ReactNode }) => {
  const t = useTranslations('sharedUi.network')
  return (
    <li className={cn(rowClassName, 'border border-dashed border-surface-border/70')}>
      <span
        aria-hidden='true'
        className={cn(glyphClassName, 'bg-surface-band text-foreground-muted')}
      >
        <IconLock />
      </span>
      <span className='grid min-w-0 flex-1 gap-0.5'>
        <span className='text-sm leading-5 font-medium'>{title}</span>
        <span className='text-xs leading-4 text-foreground-muted touch:text-sm/5'>{description}</span>
      </span>
      <span className='shrink-0 text-xs text-foreground-muted max-sm:hidden'>{t('alwaysAllowed')}</span>
    </li>
  )
}

/** Text field and button that add one or more ranges. Enter adds as well, without submitting a surrounding form. */
export const IpRangeAddField = ({
  label,
  description,
  error,
  value,
  placeholder,
  disabled,
  readOnly,
  inputRef,
  action,
  onValueChange,
  onAdd
}: {
  label: string
  description?: ReactNode
  error?: ReactNode
  value: string
  placeholder?: string
  disabled?: boolean
  readOnly?: boolean
  inputRef?: Ref<HTMLInputElement>
  /** The add button. */
  action: ReactNode
  onValueChange: (value: string) => void
  onAdd: () => void
}) => {
  const id = useId()
  const descriptionId = description ? `${id}-description` : undefined
  const errorId = error ? `${id}-error` : undefined
  return (
    <div className='grid min-w-0 gap-2'>
      <div className='flex min-w-0 gap-2 max-[24rem]:flex-col'>
        <Input
          ref={inputRef}
          id={id}
          aria-label={label}
          aria-describedby={[descriptionId, errorId].filter(Boolean).join(' ') || undefined}
          aria-invalid={error ? true : undefined}
          className='flex-1 font-mono aria-invalid:border-danger'
          name='network'
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          placeholder={placeholder}
          value={value}
          disabled={disabled}
          readOnly={readOnly}
          onChange={event => onValueChange(event.target.value)}
          onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            onAdd()
          }}
        />
        {action}
      </div>
      {error && errorId ? (
        <FieldValidation
          id={errorId}
          error={error}
        />
      ) : null}
      {description ? (
        <p
          id={descriptionId}
          className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'
        >
          {description}
        </p>
      ) : null}
    </div>
  )
}
