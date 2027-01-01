'use client'

import { Fragment, type ReactElement, type ReactNode } from 'react'
import { IconDots } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ContextMenuContent, ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { MutationButton } from '@/components/ui/mutation-button'
import { useActionsWait } from '@/shared/ui/actions-wait'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import type { MachineAction, MachineActionGroup, MachinePrimaryAction } from './machine-action'

type Navigate = (action: MachineAction, event: { preventDefault: () => void }) => void

type MenuProps = {
  /** The machine the menu is about. */
  name: string
  groups: readonly MachineActionGroup[]
  /** Hears of a link that is followed, such as to close the menu of a phone. */
  onNavigate?: Navigate
}

const Label = ({ action: { icon: Icon, label } }: { action: MachineAction }) => (
  <>
    <Icon
      aria-hidden
      className='size-4'
    />
    {label}
  </>
)

const ActionLink = ({
  action,
  href,
  onNavigate,
  ...props
}: { action: MachineAction; href: NonNullable<MachineAction['href']>; onNavigate?: Navigate } & Omit<
  React.ComponentProps<typeof Link>,
  'href' | 'onNavigate'
>) => (
  <Link
    {...props}
    href={href}
    prefetch={false}
    onNavigate={onNavigate && (event => onNavigate(action, event))}
  >
    <Label action={action} />
  </Link>
)

/** The groups with a line above the ones that destroy something. */
const Groups = ({
  groups,
  separator,
  children
}: {
  groups: readonly MachineActionGroup[]
  separator: ReactNode
  children: (action: MachineAction, danger: boolean) => ReactNode
}) => {
  const waiting = useActionsWait()
  return groups.map(({ id, actions }, index) => (
    <Fragment key={id}>
      {id === 'danger' && index > 0 ? separator : null}
      {actions.map(action => (
        <Fragment key={action.id}>
          {children(waiting && !action.href ? { ...action, disabled: true } : action, id === 'danger')}
        </Fragment>
      ))}
    </Fragment>
  ))
}

/** The entries alone, for a list that opens the menu of its rows itself. */
export const MachineContextMenuItems = ({ groups, onNavigate }: Omit<MenuProps, 'name'>) => (
  <Groups
    groups={groups}
    separator={<ContextMenuSeparator />}
  >
    {(action, danger) =>
      action.href ? (
        <ContextMenuItem
          asChild
          disabled={action.disabled}
        >
          <ActionLink
            action={action}
            href={action.href}
            onNavigate={onNavigate}
          />
        </ContextMenuItem>
      ) : (
        <ContextMenuItem
          variant={danger ? 'danger' : 'default'}
          disabled={action.disabled}
          onSelect={action.onSelect}
        >
          <Label action={action} />
        </ContextMenuItem>
      )
    }
  </Groups>
)

/** What a right click or a long press on a machine opens. Goes into a `ContextMenu` beside its trigger. */
export const MachineContextMenu = ({ name, ...menu }: MenuProps) => {
  const t = useTranslations('sharedUi.machineActions')
  return (
    <ContextMenuContent aria-label={t('actionsFor', { name })}>
      <MachineContextMenuItems {...menu} />
    </ContextMenuContent>
  )
}

/** The same actions behind a "…" button, in the heading of a machine's page and in a row. Nothing without actions. */
export const MachineActionsMenu = ({
  name,
  groups,
  onNavigate,
  trigger
}: MenuProps & {
  /** Replaces the button of a page's heading, such as with a smaller one in a row. */
  trigger?: ReactElement
}) => {
  const t = useTranslations('sharedUi.machineActions')
  if (groups.length === 0) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {trigger ?? (
          <Button
            size='icon-md'
            variant='secondary'
            aria-label={t('more')}
            title={t('more')}
          >
            <IconDots
              aria-hidden
              className='size-4'
            />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align='end'
        aria-label={t('actionsFor', { name })}
      >
        <Groups
          groups={groups}
          separator={<DropdownMenuSeparator />}
        >
          {(action, danger) =>
            action.href ? (
              <DropdownMenuItem
                asChild
                disabled={action.disabled}
              >
                <ActionLink
                  action={action}
                  href={action.href}
                  onNavigate={onNavigate}
                />
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                variant={danger ? 'danger' : 'default'}
                disabled={action.disabled}
                onSelect={action.onSelect}
              >
                <Label action={action} />
              </DropdownMenuItem>
            )
          }
        </Groups>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The heading of a machine's page: the action that fits its state as a button, then the menu of the rest. On a phone the
 * button is in the bar of the page.
 */
export const MachineHeaderActions = ({
  name,
  primary,
  groups
}: {
  name: string
  primary: MachinePrimaryAction | null
  groups: readonly MachineActionGroup[]
}) => {
  const PrimaryIcon = primary?.icon
  const waiting = useActionsWait()
  return (
    <>
      {primary && PrimaryIcon ? (
        <PageBarAction
          place='heading'
          icon={PrimaryIcon}
          label={primary.pending ? primary.pendingLabel : primary.label}
          accent={primary.variant === 'primary'}
          pending={primary.pending}
          disabled={waiting || primary.disabled}
          onClick={primary.onSelect}
        >
          <MutationButton
            variant={primary.variant}
            pending={primary.pending}
            pendingLabel={primary.pendingLabel}
            disabled={waiting || primary.disabled}
            onClick={primary.onSelect}
          >
            <PrimaryIcon
              aria-hidden
              className='size-4'
            />
            {primary.label}
          </MutationButton>
        </PageBarAction>
      ) : null}
      <MachineActionsMenu
        name={name}
        groups={groups}
      />
    </>
  )
}
