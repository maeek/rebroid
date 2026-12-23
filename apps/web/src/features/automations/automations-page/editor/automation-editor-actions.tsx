'use client'

import { useRef, useState, type ReactNode, type Ref } from 'react'
import {
  IconAdjustments,
  IconDeviceFloppy,
  IconDownload,
  IconHistory,
  IconSettings,
  IconTrash,
  IconUpload
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { GradientSparklesIcon } from '@/components/icons/gradient-sparkles-icon'
import { Button } from '@/components/ui/button'
import { DialogClose, DialogFooter, DialogHeader } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { MutationButton } from '@/components/ui/mutation-button'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { useMediaQuery } from '@/hooks/use-media-query'
import { cn } from '@/lib/utils'
import { compactPageActionClassName } from '@/shared/ui/page/page-header'

export const AutomationEditorActions = ({
  busy,
  details,
  saving = false,
  saved = false,
  canSaveOrExport,
  canSave = canSaveOrExport,
  canDraftFromPrompt,
  canDelete,
  yamlOpen,
  onDelete,
  onDraftFromPrompt,
  onExport,
  onImport,
  onRunHistory,
  onSchedule,
  onSave,
  onToggleYaml
}: {
  busy: boolean
  details?: ReactNode
  saving?: boolean
  saved?: boolean
  canSaveOrExport: boolean
  canSave?: boolean
  canDraftFromPrompt: boolean
  canDelete: boolean
  yamlOpen: boolean
  onDelete: () => void
  onDraftFromPrompt: () => void
  onExport: () => void
  onImport: () => void
  onSchedule?: () => void
  onRunHistory?: () => void
  onSave: () => void
  onToggleYaml: () => void
}) => {
  const t = useTranslations('automationEditor.actions')
  const isDesktop = useDesktopViewport()
  const editorMode = yamlOpen ? 'yaml' : 'visual'
  const quickActionsOnPhone = !yamlOpen
  const menuIoClassName = cn('gap-2 px-3 py-2 2xl:hidden', quickActionsOnPhone && 'max-lg:hidden')
  const menuTriggerRef = useRef<HTMLButtonElement>(null)
  const pendingMenuAction = useRef<(() => void) | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  // Wide screens show Import and Export in the toolbar; when Details is all the menu would hold, it is a button instead.
  const wideViewport = useMediaQuery(wideToolbarViewport, null)
  const detailsOnly = isDesktop === true && wideViewport === true && !onSchedule && !onRunHistory && !canDelete

  return (
    <>
      {/*
        Phones in the visual editor have undo and redo in the bottom bar, which frees the start of the second row for
        these; wide screens show them all, and in between Import and Export wait in the menu.
      */}
      <div
        data-workflow-quick-actions=''
        className='flex items-center gap-2'
      >
        {canDraftFromPrompt ? (
          <div
            data-toolbar-pill=''
            className={cn(actionPillClassName, 'flex', !quickActionsOnPhone && 'max-lg:hidden')}
          >
            <IconAction
              label={t('draftWithAi')}
              disabled={busy}
              onClick={onDraftFromPrompt}
            >
              <GradientSparklesIcon className='size-4' />
            </IconAction>
          </div>
        ) : null}
        <div
          role='group'
          aria-label={t('importExport')}
          data-toolbar-pill=''
          className={cn(actionPillClassName, quickActionsOnPhone ? 'flex lg:max-2xl:hidden' : 'hidden 2xl:flex')}
        >
          <IconAction
            label={t('import')}
            disabled={busy}
            onClick={onImport}
          >
            <IconUpload className='size-4' />
          </IconAction>
          <IconAction
            label={t('export')}
            disabled={busy || !canSaveOrExport}
            onClick={onExport}
          >
            <IconDownload className='size-4' />
          </IconAction>
        </div>
      </div>
      {detailsOnly ? (
        <div
          data-toolbar-pill=''
          className={cn(actionPillClassName, 'flex')}
        >
          <IconAction
            ref={menuTriggerRef}
            label={t('details')}
            disabled={busy || yamlOpen}
            onClick={() => setDetailsOpen(true)}
          >
            <IconAdjustments className='size-4' />
          </IconAction>
        </div>
      ) : (
        <DropdownMenu
          onOpenChangeComplete={open => {
            if (open) return
            const action = pendingMenuAction.current
            pendingMenuAction.current = null
            action?.()
          }}
        >
          <DropdownMenuTrigger asChild>
            <Button
              ref={menuTriggerRef}
              type='button'
              data-workflow-more=''
              data-toolbar-pill=''
              variant='secondary'
              size='icon-md'
              className='max-lg:size-11'
              disabled={busy}
              aria-label={t('more')}
            >
              <IconSettings
                aria-hidden
                className='size-4'
              />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align='end'
            className='scrollbar-thin max-h-(--available-height) min-w-44 overflow-y-auto transform-gpu overscroll-contain p-2'
          >
            {isDesktop === false ? (
              <>
                <DropdownMenuRadioGroup
                  aria-label={t('mode')}
                  value={editorMode}
                  onValueChange={value => {
                    pendingMenuAction.current = () => {
                      menuTriggerRef.current?.focus({ preventScroll: true })
                      if (value !== editorMode) onToggleYaml()
                    }
                  }}
                >
                  <DropdownMenuRadioItem
                    className='gap-2 px-3 py-2'
                    value='visual'
                  >
                    {t('visualMode')}
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem
                    className='gap-2 px-3 py-2'
                    value='yaml'
                  >
                    {t('yamlMode')}
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                {canDraftFromPrompt && !quickActionsOnPhone ? (
                  <DropdownMenuItem
                    disabled={busy}
                    className='gap-2 px-3 py-2'
                    onSelect={() => {
                      pendingMenuAction.current = onDraftFromPrompt
                    }}
                  >
                    <GradientSparklesIcon className='size-4' />
                    {t('draftWithAi')}
                  </DropdownMenuItem>
                ) : null}
              </>
            ) : null}
            <DropdownMenuItem
              disabled={busy || yamlOpen}
              className='gap-2 px-3 py-2'
              onSelect={() => {
                pendingMenuAction.current = () => setDetailsOpen(true)
              }}
            >
              <IconAdjustments className='size-4' />
              {t('details')}
            </DropdownMenuItem>
            {onSchedule && (
              <DropdownMenuItem
                onSelect={() => {
                  pendingMenuAction.current = onSchedule
                }}
              >
                {t('schedule')}
              </DropdownMenuItem>
            )}
            {onRunHistory ? (
              <DropdownMenuItem
                className='gap-2 px-3 py-2'
                onSelect={() => {
                  pendingMenuAction.current = onRunHistory
                }}
              >
                <IconHistory className='size-4' />
                {t('runHistory')}
              </DropdownMenuItem>
            ) : null}
            {/* Wide screens show Import and Export in the toolbar. */}
            <DropdownMenuSeparator className={cn('2xl:hidden', quickActionsOnPhone && 'max-lg:hidden')} />
            <DropdownMenuItem
              disabled={busy}
              className={menuIoClassName}
              onSelect={onImport}
            >
              <IconUpload className='size-4' />
              {t('import')}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={busy || !canSaveOrExport}
              className={menuIoClassName}
              onSelect={onExport}
            >
              <IconDownload className='size-4' />
              {t('export')}
            </DropdownMenuItem>
            {canDelete ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={busy}
                  className='gap-2 px-3 py-2 text-danger'
                  onSelect={() => {
                    pendingMenuAction.current = onDelete
                  }}
                >
                  <IconTrash className='size-4' />
                  {t('delete')}
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <MutationButton
        data-workflow-save=''
        className={cn('max-lg:h-11', compactPageActionClassName)}
        pending={saving}
        pendingLabel={t('saving')}
        success={saved}
        disabled={busy || !canSave}
        onClick={onSave}
      >
        <IconDeviceFloppy
          aria-hidden
          className='size-4'
        />
        {t('save')}
      </MutationButton>
      {details ? (
        <ResponsiveDialog
          open={detailsOpen && !busy && !yamlOpen}
          onOpenChange={setDetailsOpen}
        >
          <ResponsiveDialogContent
            data-editor-dialog=''
            dialogClassName='max-h-[85dvh] overflow-y-auto'
            drawerClassName='max-h-[92dvh]'
            finalFocus={menuTriggerRef}
            showCloseButton={false}
          >
            <ResponsiveDialogBody>
              <DialogHeader>
                <ResponsiveDialogTitle>{t('details')}</ResponsiveDialogTitle>
                <ResponsiveDialogDescription>{t('detailsDescription')}</ResponsiveDialogDescription>
              </DialogHeader>
              {details}
              <DialogFooter>
                <DialogClose asChild>
                  <Button
                    type='button'
                    variant='secondary'
                  >
                    {t('done')}
                  </Button>
                </DialogClose>
              </DialogFooter>
            </ResponsiveDialogBody>
          </ResponsiveDialogContent>
        </ResponsiveDialog>
      ) : null}
    </>
  )
}

/** The rounded band behind toolbar icon buttons, the same height as the editor mode switch. */
/** Where Import and Export leave the menu for the toolbar: the `2xl` breakpoint. */
const wideToolbarViewport = '(min-width: 96rem)'

const actionPillClassName = 'gap-0.5 rounded-full bg-surface-band p-0.5'

/** An icon-only toolbar button in an action pill, whose name shows in a tooltip. */
function IconAction({
  ref,
  label,
  disabled,
  onClick,
  children
}: {
  ref?: Ref<HTMLButtonElement>
  label: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          ref={ref}
          type='button'
          variant='ghost'
          size='icon-md'
          className='size-[calc(var(--page-header-control-visual-size)-0.25rem)] rounded-full text-foreground-muted hover:text-foreground max-lg:size-10'
          disabled={disabled}
          aria-label={label}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
