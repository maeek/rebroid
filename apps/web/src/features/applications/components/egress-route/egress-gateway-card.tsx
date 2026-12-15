'use client'

import type { ReactNode } from 'react'
import {
  IconAlertTriangle,
  IconChevronDown,
  IconPlus,
  IconRefresh,
  IconRouteAltLeft,
  IconRouteOff
} from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { useAddEgressGateway } from './use-add-egress-gateway'
import { useEgressGatewayText } from './use-egress-gateway-text'
import type { BadgeTone } from '@/components/ui/badge'
import type { EgressGatewayOption } from '@/shared/contracts/egress-gateways'

const manageGatewaysHref = '/security/egress-gateways'

const cardTones: Record<BadgeTone, { border: string; icon: string }> = {
  neutral: { border: 'border-control-border/35', icon: 'bg-surface-band text-foreground-muted' },
  info: { border: 'border-control-border/35', icon: 'bg-info/12 text-info' },
  success: { border: 'border-control-border/35', icon: 'bg-success/12 text-success' },
  warning: { border: 'border-warning/45', icon: 'bg-warning/14 text-warning' },
  danger: { border: 'border-danger/45', icon: 'bg-danger/12 text-danger' }
}

const GatewayCardShell = ({
  tone = 'neutral',
  dashed = false,
  icon,
  title,
  description,
  action
}: {
  tone?: BadgeTone
  dashed?: boolean
  icon: ReactNode
  title: ReactNode
  description: ReactNode
  action?: ReactNode
}) => (
  <div
    className={cn(
      'flex min-w-0 flex-wrap items-center gap-3 rounded-control border p-3',
      dashed ? 'border-dashed border-control-border/55' : cn('bg-control/40', cardTones[tone].border)
    )}
  >
    <span
      aria-hidden='true'
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-control [&_svg]:size-[1.125rem]',
        cardTones[tone].icon
      )}
    >
      {icon}
    </span>
    <div className='grid min-w-48 flex-1 gap-0.5'>
      <div className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm leading-5 font-medium touch:text-base/6'>
        {title}
      </div>
      <p className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'>{description}</p>
    </div>
    {action ? <div className='ml-auto shrink-0'>{action}</div> : null}
  </div>
)

/**
 * The gateway a routed device uses, as a card with its state; Change picks another from a menu. People who manage
 * gateways can add one from here: it opens the add dialog in place and selects the new gateway.
 */
export const EgressGatewayCard = (props: EgressGatewayCardProps) => {
  const { canManageGateways = false, onValueChange, onRetry } = props
  const adding = useAddEgressGateway(canManageGateways, option => {
    onValueChange(option.id)
    // The caller's list catches up by reading the options again.
    onRetry?.()
  })
  return (
    <>
      <EgressGatewayCardBody
        {...props}
        options={adding.withAdded(props.options)}
        onAdd={adding.available ? adding.start : undefined}
      />
      {adding.dialog}
    </>
  )
}

type EgressGatewayCardProps = {
  id?: string
  /** The chosen gateway id, or an empty string while none is chosen. */
  value: string
  options: EgressGatewayOption[]
  /** The saved gateway, named next to a new choice until it is saved. */
  savedGateway?: { id: string; name: string } | null
  loading?: boolean
  loadError?: string
  onRetry?: () => void
  /** Platform administrators can add a gateway from here and get a way to the gateway list. */
  canManageGateways?: boolean
  disabled?: boolean
  onValueChange: (gatewayId: string) => void
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}

/** Adds a gateway in place when it can, or links to the gateway list for people who manage gateways. */
const AddGatewayAction = ({
  canManageGateways,
  disabled,
  onAdd
}: {
  canManageGateways: boolean
  disabled: boolean
  onAdd?: () => void
}) => {
  const t = useTranslations('applications.components.egressRoute.card')
  if (onAdd)
    return (
      <Button
        type='button'
        variant='outline'
        size='sm'
        disabled={disabled}
        onClick={onAdd}
      >
        <IconPlus aria-hidden />
        {t('add')}
      </Button>
    )
  if (!canManageGateways) return null
  return (
    <Button
      asChild
      variant='outline'
      size='sm'
    >
      <Link href={manageGatewaysHref}>
        <IconPlus aria-hidden />
        {t('add')}
      </Link>
    </Button>
  )
}

const EgressGatewayCardBody = ({
  id,
  value,
  options,
  savedGateway,
  loading = false,
  loadError,
  onRetry,
  canManageGateways = false,
  disabled = false,
  onValueChange,
  onAdd,
  'aria-describedby': describedBy,
  'aria-invalid': invalid
}: EgressGatewayCardProps & {
  /** Opens the add dialog; unset while this person cannot add a gateway here. */
  onAdd?: () => void
}) => {
  const t = useTranslations('applications.components.egressRoute.card')
  const text = useEgressGatewayText()
  if (options.length === 0) {
    if (loading) return <EgressGatewayCardSkeleton />
    if (loadError) {
      return (
        <GatewayCardShell
          tone='danger'
          icon={<IconAlertTriangle aria-hidden />}
          title={t('loadFailed')}
          description={loadError}
          action={
            <Button
              type='button'
              variant='outline'
              size='sm'
              onClick={onRetry}
            >
              <IconRefresh aria-hidden />
              {t('retry')}
            </Button>
          }
        />
      )
    }
    return (
      <GatewayCardShell
        dashed
        icon={<IconRouteOff aria-hidden />}
        title={t('emptyTitle')}
        description={canManageGateways ? t('emptyManage') : t('emptyAdmin')}
        action={
          <AddGatewayAction
            canManageGateways={canManageGateways}
            disabled={disabled}
            onAdd={onAdd}
          />
        }
      />
    )
  }

  const chosen = options.find(option => option.id === value)
  const state = chosen ? text.state(chosen.state) : undefined

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          id={id}
          type='button'
          variant='outline'
          size='sm'
          disabled={disabled}
          aria-label={chosen ? t('changeLabel') : t('chooseLabel')}
          aria-describedby={describedBy}
          aria-invalid={invalid}
        >
          {chosen ? t('change') : t('choose')}
          <IconChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align='end'
        className='w-80 max-w-[calc(100vw-2rem)]'
      >
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next: string) => onValueChange(next)}
        >
          {options.map(option => {
            const optionState = text.state(option.state)
            return (
              <DropdownMenuRadioItem
                key={option.id}
                value={option.id}
                className='gap-3'
              >
                <span className='min-w-0 flex-1 truncate'>{option.name}</span>
                <DataGridStatus
                  tone={optionState.tone}
                  pulse={option.state === 'reconnecting'}
                  className='shrink-0 text-xs text-foreground-muted'
                >
                  {optionState.label}
                </DataGridStatus>
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
        {canManageGateways ? (
          <>
            <DropdownMenuSeparator />
            {onAdd ? (
              <DropdownMenuItem onSelect={onAdd}>
                <IconPlus aria-hidden />
                {t('add')}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem asChild>
              <Link href={manageGatewaysHref}>{t('manage')}</Link>
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  if (!chosen || !state) {
    return (
      <GatewayCardShell
        dashed
        icon={<IconRouteAltLeft aria-hidden />}
        title={t('noneChosenTitle')}
        description={t('noneChosenDescription')}
        action={menu}
      />
    )
  }

  const previous = savedGateway && savedGateway.id !== chosen.id ? savedGateway.name : null
  return (
    <GatewayCardShell
      tone={state.tone}
      icon={<IconRouteAltLeft aria-hidden />}
      title={
        <>
          <span className='min-w-0 truncate'>{chosen.name}</span>
          <DataGridStatus
            tone={state.tone}
            pulse={chosen.state === 'reconnecting'}
            className='text-xs font-normal'
          >
            {state.label}
          </DataGridStatus>
          {previous ? (
            <span className='text-xs font-normal text-foreground-muted'>{t('previous', { name: previous })}</span>
          ) : null}
        </>
      }
      description={state.description}
      action={menu}
    />
  )
}

/** Holds the card's place while the gateways load, so nothing moves when they arrive. */
const EgressGatewayCardSkeleton = () => (
  <div
    aria-hidden='true'
    className='flex items-center gap-3 rounded-control border border-control-border/35 p-3'
  >
    <Skeleton className='size-9 rounded-control' />
    <div className='grid flex-1 gap-2'>
      <Skeleton className='h-3.5 w-2/5' />
      <Skeleton className='h-3 w-3/4' />
    </div>
    <Skeleton className='h-8 w-24 rounded-control' />
  </div>
)
