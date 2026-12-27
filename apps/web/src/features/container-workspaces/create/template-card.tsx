'use client'

import { useId, useState } from 'react'
import { IconDotsVertical } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { MutationButton } from '@/components/ui/mutation-button'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { containerWorkspaceCondition, containerWorkspaceHref } from '@/shared/model/machines/container-workspace'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import type { ContainerWorkspace, WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

/**
 * Has the main action of a card answer everywhere on it. The button may not shrink while it is pressed: its scale would
 * hold the area to the button itself, and the click would miss.
 */
const wholeCardClassName =
  "after:absolute after:inset-0 after:rounded-panel after:content-[''] motion-safe:active:scale-none"

/** Why nothing can start from a template now, as `containerWorkspaces.create.blocked.*` says it. */
const blockOf = ({ management, needsFirewall }: WorkspaceTemplate) => {
  if (management && management.settings === null) return 'unreadable'
  return needsFirewall ? 'firewall' : null
}

/**
 * The container that a card opens. A running one comes first, then the one that changed last. One that is being deleted
 * has nothing to open.
 */
const openable = (own: readonly ContainerWorkspace[]) =>
  own
    .filter(({ state }) => state !== 'removing')
    .toSorted(
      (a, b) => Number(b.state === 'running') - Number(a.state === 'running') || b.updatedAt.localeCompare(a.updatedAt)
    )
    .at(0)

/** One app or desktop: starts a container, or opens the one the account already has. */
export const TemplateCard = ({
  template,
  description,
  own,
  starting,
  disabled,
  onStart
}: {
  template: WorkspaceTemplate
  description?: string
  /** The containers the account has from it. */
  own: readonly ContainerWorkspace[]
  /** A container starts from it now. */
  starting: boolean
  /** Another container starts now. */
  disabled: boolean
  /** `keepHome` is false for a container that keeps no files, and left out for what the template says. */
  onStart: (keepHome?: false) => void
}) => {
  const t = useTranslations('containerWorkspaces')
  const id = useId()
  const { name, home } = template
  // The container that starts now arrives in the list before its page opens, and must not change the card until then.
  const [known, setKnown] = useState(own)
  if (!starting && known !== own) setKnown(own)
  const existing = openable(known)
  const blocked = blockOf(template)
  const mayStart = blocked === null && known.length < template.containersPerUser
  const state = (existing ?? known.at(0)) && containerWorkspaceCondition(existing ?? known[0])
  const held = disabled || starting
  const start = (another: boolean) => (
    <MutationButton
      size='sm'
      variant='secondary'
      aria-label={t(another ? 'create.startAnotherNamed' : 'create.startNamed', { name })}
      aria-describedby={`${id}-description`}
      pending={starting}
      pendingLabel={t('create.starting')}
      disabled={disabled || !mayStart}
      className={another ? 'relative z-10' : wholeCardClassName}
      onClick={() => onStart()}
    >
      {t(another ? 'create.startAnother' : 'create.start')}
    </MutationButton>
  )

  return (
    <li
      data-template={template.id}
      className={cn(
        panelSurfaceClassName,
        'relative flex min-w-0 flex-col gap-3 p-4',
        (existing || mayStart) && !disabled && 'hover:border-control-border-strong/50 motion-safe:transition-colors'
      )}
    >
      <div className='flex min-w-0 items-start gap-3'>
        <WorkspaceIconTile
          imageId={template.image.id ?? ''}
          name={name}
          color={template.color}
        />
        <div className='grid min-w-0 flex-1'>
          <div className='flex min-w-0 items-center gap-2'>
            <h2 className='line-clamp-2 min-w-0 font-medium [overflow-wrap:anywhere]'>{name}</h2>
            {template.enabled ? null : (
              <Badge
                variant='neutral'
                className='shrink-0'
              >
                {t('create.notOffered')}
              </Badge>
            )}
          </div>
          {description ? <p className='line-clamp-2 text-sm text-foreground-muted'>{description}</p> : null}
        </div>
      </div>
      <div className='mt-auto flex flex-wrap items-center justify-between gap-2'>
        <div
          id={`${id}-description`}
          className='grid min-w-0 flex-1 basis-36 gap-0.5 text-xs text-foreground-muted'
        >
          {state ? (
            <p>
              {known.length > 1
                ? t('create.ownMany', { count: known.length })
                : t('create.ownOne', { state: t(`state.${state}`) })}
            </p>
          ) : null}
          <p>
            {blocked ? t(`create.blocked.${blocked}`) : t(`create.home.${home === 'temporary' ? 'temporary' : 'kept'}`)}
          </p>
        </div>
        <div className='ms-auto flex shrink-0 items-center gap-2'>
          {existing ? (
            <>
              {known.length < template.containersPerUser ? start(true) : null}
              <Button
                asChild
                size='sm'
                variant='secondary'
                className={cn(wholeCardClassName, held && 'pointer-events-none opacity-50')}
              >
                <Link
                  href={containerWorkspaceHref(existing.id)}
                  aria-label={t('create.openNamed', { name })}
                  aria-describedby={`${id}-description`}
                  aria-disabled={held || undefined}
                  tabIndex={held ? -1 : undefined}
                >
                  {t('actions.open')}
                </Link>
              </Button>
            </>
          ) : (
            start(false)
          )}
          {mayStart && home !== 'temporary' ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size='icon-sm'
                  variant='ghost'
                  className='relative z-10'
                  aria-label={t('create.more', { name })}
                  disabled={held}
                >
                  <IconDotsVertical aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align='end'>
                <DropdownMenuItem onSelect={() => onStart(false)}>{t('create.startEphemeral')}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>
    </li>
  )
}
