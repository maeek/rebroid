'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { IconArrowBackUp, IconArrowForwardUp } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { EditableTitle } from '@/shared/ui/page/editable-title'
import { PageBreadcrumbs } from '@/shared/ui/page/page-breadcrumbs'
import { PageContent } from '@/shared/ui/page/page-layout'
import { WorkspaceSearchSlot } from '@/shared/ui/workspace-search/header-slot'
import { handleEditorHistoryShortcut, type useAutomationEditorHistory } from './use-automation-editor-history'
import styles from './workflow-editor-workspace.module.css'

export const WorkflowEditorWorkspace = ({
  title,
  actions,
  children,
  yamlOpen,
  disabled = false,
  history,
  onRename,
  onToggleYaml
}: {
  title: ReactNode
  actions: ReactNode
  children: ReactNode
  yamlOpen: boolean
  disabled?: boolean
  history?: Pick<ReturnType<typeof useAutomationEditorHistory>, 'canUndo' | 'canRedo' | 'undo' | 'redo'>
  onRename?: (name: string) => void
  onToggleYaml: () => void
}) => {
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
    const shortcut = (event: KeyboardEvent) => handleEditorHistoryShortcut(event, history)
    workspace.addEventListener('keydown', shortcut)
    return () => workspace.removeEventListener('keydown', shortcut)
  }, [disabled, history])

  return (
    <div
      ref={workspaceRef}
      className={cn('min-w-0', styles.workspace, yamlOpen && styles.yamlWorkspace)}
    >
      <header
        ref={toolbarRef}
        data-workflow-toolbar=''
        className={cn(
          'sticky top-(--workflow-toolbar-top) z-30 flex min-w-0 flex-col gap-x-4 gap-y-2 bg-background px-(--page-inline-gutter) pt-(--page-header-top-inset) pb-3 lg:flex-row lg:flex-wrap lg:items-start',
          styles.toolbar
        )}
      >
        <div
          data-workflow-title=''
          className='min-w-0 lg:flex-[1_1_16rem]'
        >
          <PageBreadcrumbs
            items={[{ label: 'Workflows', href: '/automations' }, { label: title }]}
            className='lg:mt-0 [&>ol]:min-h-(--page-header-control-size) [&>ol]:flex-nowrap [&>ol]:items-center'
            currentContent={
              <span
                role='heading'
                aria-level={1}
                className='block min-w-0 max-w-full truncate'
              >
                <EditableTitle
                  title={title}
                  label='Workflow name'
                  onRename={disabled || yamlOpen ? undefined : onRename}
                />
              </span>
            }
          />
        </div>

        <div
          className={cn(
            'flex min-h-(--page-header-control-size) min-w-0 items-center justify-between gap-2 lg:gap-3',
            styles.controls
          )}
        >
          <div className={cn('flex items-center gap-2', styles.controls)}>
            <EditorModeControl
              yamlOpen={yamlOpen}
              disabled={disabled}
              onToggleYaml={onToggleYaml}
            />
            <div
              role='group'
              aria-label='Workflow edit history'
              className={cn('flex items-center', styles.historyControls)}
            >
              <Button
                type='button'
                size='icon-sm'
                variant='ghost'
                aria-label='Undo'
                title='Undo (Ctrl/⌘+Z)'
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
                aria-label='Redo'
                title='Redo (Ctrl/⌘+Shift+Z)'
                className='max-lg:size-11'
                disabled={disabled || !history?.canRedo}
                onClick={history?.redo}
              >
                <IconArrowForwardUp aria-hidden />
              </Button>
            </div>
          </div>
          <div className={cn('flex items-center gap-2', styles.controls)}>{actions}</div>
        </div>
        <WorkspaceSearchSlot className='hidden shrink-0 lg:block' />
      </header>
      <PageContent
        className={cn(
          'pt-(--workflow-workspace-gap)',
          yamlOpen ? 'min-h-0 pb-(--workflow-workspace-gap)' : 'xl:pb-(--workflow-workspace-gap)'
        )}
      >
        <fieldset
          aria-label='Workflow editor'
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
  const option =
    'relative z-10 h-[calc(var(--page-header-control-visual-size)-0.375rem)] rounded-control px-3 whitespace-nowrap text-sm font-medium transition-colors duration-150 ease-out disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
  return (
    <div
      role='group'
      aria-label='Editor mode'
      className='relative hidden grid-cols-2 rounded-control border border-surface-border/70 bg-surface-band/35 p-0.5 lg:grid'
    >
      <span
        aria-hidden
        className={cn(
          'absolute inset-y-0.5 left-0.5 w-[calc(50%-0.125rem)] rounded-control border border-surface-border/65 bg-control shadow-control transition-transform duration-200 ease-out motion-reduce:transition-none',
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
        Visual editor
      </button>
      <button
        type='button'
        aria-pressed={yamlOpen}
        disabled={disabled}
        className={cn(option, yamlOpen ? 'text-foreground' : 'text-foreground-muted hover:text-foreground')}
        onClick={yamlOpen ? undefined : onToggleYaml}
      >
        YAML
      </button>
    </div>
  )
}
