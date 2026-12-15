'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { IconArrowBackUp, IconArrowForwardUp } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { EditableTitle } from '@/shared/ui/page/editable-title'
import { PageBreadcrumbs } from '@/shared/ui/page/page-breadcrumbs'
import { PageContent } from '@/shared/ui/page/page-layout'
import { WorkspaceSearchSlot } from '@/shared/ui/workspace-search/header-slot'
import { canvasFloatingPanelClassName } from '../steps/canvas/canvas-panel'
import { handleEditorHistoryShortcut, type useAutomationEditorHistory } from './use-automation-editor-history'
import styles from './workflow-editor-workspace.module.css'

export const WorkflowEditorWorkspace = ({
  title,
  actions,
  runAction,
  children,
  yamlOpen,
  disabled = false,
  history,
  onRename,
  onToggleYaml
}: {
  title: ReactNode
  actions: ReactNode
  /** Runs the workflow; sits beside undo and redo. */
  runAction?: ReactNode
  children: ReactNode
  yamlOpen: boolean
  disabled?: boolean
  history?: Pick<ReturnType<typeof useAutomationEditorHistory>, 'canUndo' | 'canRedo' | 'undo' | 'redo'>
  onRename?: (name: string) => void
  onToggleYaml: () => void
}) => {
  // The visual editor is a full-bleed canvas on xl: the toolbar floats over it as panels.
  const t = useTranslations('automationEditor.workspace')
  const floating = !yamlOpen
  const workspaceRef = useRef<HTMLDivElement>(null)
  const toolbarRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const workspace = workspaceRef.current
    const toolbar = toolbarRef.current
    if (!workspace || !toolbar) return
    const updateToolbarHeight = () => {
      workspace.style.setProperty('--workflow-toolbar-height', `${toolbar.offsetHeight}px`)
    }
    updateToolbarHeight()

    const observer = new ResizeObserver(updateToolbarHeight)
    observer.observe(toolbar)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const workspace = workspaceRef.current
    if (!workspace || !history || disabled) return
    // Clicking the canvas background leaves focus on the page itself, so listen there too, not only inside the editor.
    const shortcut = (event: KeyboardEvent) => {
      const target = event.target
      const onPage = target === document.body || target === document.documentElement
      if (!onPage && !(target instanceof Node && workspace.contains(target))) return
      handleEditorHistoryShortcut(event, history)
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [disabled, history])

  return (
    <div
      ref={workspaceRef}
      // The editor takes the whole screen beside the navigation, so the shortcuts rail stays out of it.
      data-hide-shortcuts=''
      className={cn('min-w-0', styles.workspace, yamlOpen && styles.yamlWorkspace)}
    >
      <header
        ref={toolbarRef}
        data-workflow-toolbar=''
        className={cn(
          'sticky top-(--workflow-toolbar-top) z-30 flex min-w-0 flex-col gap-x-4 gap-y-2 bg-background px-(--page-inline-gutter) pt-(--page-header-top-inset) pb-3 lg:flex-row lg:flex-wrap lg:items-start',
          floating &&
            'xl:pointer-events-none xl:fixed xl:inset-x-0 xl:top-0 xl:items-center xl:gap-2 xl:bg-transparent xl:pt-2 xl:pr-2 xl:pb-0 xl:pl-[calc(var(--shell-sidebar-offset)+0.5rem)]',
          styles.toolbar
        )}
      >
        <div
          data-workflow-title=''
          className={cn(
            'min-w-0 lg:flex-[1_1_16rem]',
            floating &&
              cn(
                'xl:pointer-events-auto xl:flex xl:h-11 xl:max-w-[36rem] xl:flex-none xl:items-center xl:px-4',
                canvasFloatingPanelClassName
              )
          )}
        >
          <PageBreadcrumbs
            items={[{ label: t('breadcrumb'), href: '/automations' }, { label: title }]}
            className={cn(
              'lg:mt-0 [&>ol]:min-h-(--page-header-control-size) [&>ol]:flex-nowrap [&>ol]:items-center',
              // The trail stays on one line, so the parent links keep their width and only the title truncates.
              'lg:[&>ol>li:not(:last-child)]:shrink-0 lg:[&>ol>li:not(:last-child)]:whitespace-nowrap'
            )}
            currentContent={
              <span
                role='heading'
                aria-level={1}
                className='block min-w-0 max-w-full truncate'
              >
                <EditableTitle
                  title={title}
                  label={t('nameLabel')}
                  onRename={disabled || yamlOpen ? undefined : onRename}
                />
              </span>
            }
          />
        </div>
        <div
          role='group'
          aria-label={t('history')}
          className={cn(
            'flex items-center',
            floating &&
              cn('max-lg:hidden xl:pointer-events-auto xl:h-11 xl:gap-0.5 xl:px-1', canvasFloatingPanelClassName),
            styles.historyControls
          )}
        >
          <Button
            type='button'
            size='icon-sm'
            variant='ghost'
            aria-label={t('undo')}
            title={t('undoShortcut')}
            className='max-lg:size-11'
            disabled={disabled || !history?.canUndo}
            onClick={history?.undo}
          >
            <IconArrowBackUp aria-hidden />
          </Button>
          <Button
            type='button'
            size='icon-sm'
            variant='ghost'
            aria-label={t('redo')}
            title={t('redoShortcut')}
            className='max-lg:size-11'
            disabled={disabled || !history?.canRedo}
            onClick={history?.redo}
          >
            <IconArrowForwardUp aria-hidden />
          </Button>
        </div>
        {runAction ? (
          // Its own grid item on small screens, where the toolbar places it; a pill beside history over the canvas.
          <div className={cn('contents', floating && cn('xl:pointer-events-auto xl:flex', styles.floatingRun))}>
            {runAction}
          </div>
        ) : null}

        <div
          className={cn(
            'flex min-h-(--page-header-control-size) min-w-0 items-center justify-between gap-2 lg:gap-3',
            // Every control here carries its own background, so over the canvas the group needs none; the pills take
            // the panel colour to stand off the canvas.
            floating &&
              cn(
                'xl:pointer-events-auto xl:ml-auto xl:h-11 xl:[&_[data-toolbar-pill]]:bg-surface-navigation',
                styles.floatingControls
              ),
            styles.controls
          )}
        >
          <div className={cn('flex items-center gap-2', styles.controls)}>
            <EditorModeControl
              yamlOpen={yamlOpen}
              disabled={disabled}
              onToggleYaml={onToggleYaml}
            />
          </div>
          <div className={cn('flex items-center gap-2', styles.controls)}>{actions}</div>
        </div>
        {/* Over the canvas the search button would be one more floating panel; ⌘K still opens search. */}
        <WorkspaceSearchSlot className={cn('hidden shrink-0 lg:block', floating && 'xl:hidden')} />
      </header>
      <PageContent
        className={cn(
          'pt-(--workflow-workspace-gap)',
          // The canvas fills the rest of the screen, so the page adds no padding of its own around it.
          yamlOpen ? 'min-h-0 pb-(--workflow-workspace-gap)' : 'pt-0 pb-0'
        )}
      >
        <fieldset
          aria-label={t('editorLabel')}
          disabled={disabled}
          inert={disabled || undefined}
          className={cn('relative z-0 min-w-0', yamlOpen && 'flex min-h-0 flex-1 flex-col')}
        >
          {children}
        </fieldset>
      </PageContent>
    </div>
  )
}

/** Two toggle buttons over a pill that slides to the active mode. */
function EditorModeControl({
  yamlOpen,
  disabled,
  onToggleYaml
}: {
  yamlOpen: boolean
  disabled: boolean
  onToggleYaml: () => void
}) {
  const t = useTranslations('automationEditor.workspace')
  const option =
    'relative z-10 h-[calc(var(--page-header-control-visual-size)-0.25rem)] rounded-full px-3 whitespace-nowrap text-sm font-medium transition-colors duration-150 ease-out disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
  return (
    <div
      role='group'
      aria-label={t('mode')}
      data-toolbar-pill=''
      className='relative hidden grid-cols-2 rounded-full bg-surface-band p-0.5 lg:grid'
    >
      <span
        aria-hidden
        className={cn(
          'absolute inset-y-0.5 left-0.5 w-[calc(50%-0.125rem)] rounded-full bg-control-hover shadow-control oled:bg-surface-floating-control transition-transform duration-200 ease-out motion-reduce:transition-none',
          yamlOpen && 'translate-x-full'
        )}
      />
      <button
        type='button'
        aria-pressed={!yamlOpen}
        disabled={disabled}
        className={cn(option, yamlOpen ? 'text-foreground-muted hover:text-foreground' : 'text-foreground')}
        onClick={yamlOpen ? onToggleYaml : undefined}
      >
        {t('visualMode')}
      </button>
      <button
        type='button'
        aria-pressed={yamlOpen}
        disabled={disabled}
        className={cn(option, yamlOpen ? 'text-foreground' : 'text-foreground-muted hover:text-foreground')}
        onClick={yamlOpen ? undefined : onToggleYaml}
      >
        {t('yamlMode')}
      </button>
    </div>
  )
}
