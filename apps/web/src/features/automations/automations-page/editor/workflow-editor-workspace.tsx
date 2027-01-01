'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { IconArrowBackUp, IconArrowForwardUp } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { cn } from '@/lib/utils'
import { machineTypeWord } from '@/shared/model/workflows/workflow-machine'
import { EditableTitle } from '@/shared/ui/page/editable-title'
import { PageActionBar, PageBarPlacesContext, PageBarSlot } from '@/shared/ui/page/page-action-bar'
import { PageContent } from '@/shared/ui/page/page-layout'
import { PageTrail } from '@/shared/ui/page/page-trail'
import { WorkspaceSearchSlot } from '@/shared/ui/workspace-search/header-slot'
import { handleEditorHistoryShortcut, type useAutomationEditorHistory } from './use-automation-editor-history'
import styles from './workflow-editor-workspace.module.css'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

export const WorkflowEditorWorkspace = ({
  title,
  actions,
  runAction,
  type,
  children,
  yamlOpen,
  disabled = false,
  history,
  onRename,
  onToggleYaml
}: {
  title: ReactNode
  actions: ReactNode
  /** Runs the workflow; sits beside undo and redo, and in the bar of a phone. */
  runAction?: ReactNode
  /** What the workflow runs on, null without a machine, and undefined until that is known. */
  type: WorkflowMachineType | null | undefined
  children: ReactNode
  yamlOpen: boolean
  disabled?: boolean
  history?: Pick<ReturnType<typeof useAutomationEditorHistory>, 'canUndo' | 'canRedo' | 'undo' | 'redo'>
  onRename?: (name: string) => void
  onToggleYaml: () => void
}) => {
  // On xl the toolbar floats as panels in both modes, so switching between the canvas and YAML moves nothing.
  const t = useTranslations('automationEditor.workspace')
  const typeName = useTranslations('sharedUi.machineType')
  const workspaceRef = useRef<HTMLDivElement>(null)
  const toolbarRef = useRef<HTMLElement>(null)
  const isDesktop = useDesktopViewport()
  const [section, setSection] = useState<HTMLDivElement | null>(null)
  const [test, setTest] = useState<HTMLDivElement | null>(null)
  const [heading, setHeading] = useState<HTMLDivElement | null>(null)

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
    <PageBarPlacesContext value={isDesktop === false ? { section, test, heading } : null}>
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
            'xl:pointer-events-none xl:fixed xl:inset-x-0 xl:top-0 xl:items-center xl:gap-2 xl:bg-transparent xl:pt-2 xl:pr-2 xl:pb-0 xl:pl-[calc(var(--shell-sidebar-offset)+0.5rem)]',
            styles.toolbar
          )}
        >
          <div
            data-workflow-title=''
            className={cn(
              'min-w-0 lg:flex-[1_1_16rem]',
              // The same band as the toolbar buttons beside it.
              'xl:pointer-events-auto xl:flex xl:h-11 xl:max-w-[36rem] xl:flex-none xl:items-center xl:rounded-full xl:bg-surface-band xl:px-4'
            )}
          >
            <PageTrail
              page='/automations/workflows/[id]'
              resource={title}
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
            {/* Holds the line's place while the workflow loads. */}
            {type === undefined ? (
              <Skeleton className='my-0.5 h-4 w-28 max-w-full xl:ml-3' />
            ) : (
              <p
                data-workflow-type=''
                className='text-sm text-foreground-muted xl:ml-3 xl:shrink-0 xl:border-l xl:border-border xl:pl-3'
              >
                {type === null
                  ? typeName('name', { type: 'none' })
                  : t('type', { type: typeName('name', { type: machineTypeWord(type) }) })}
              </p>
            )}
          </div>
          <div
            role='group'
            aria-label={t('history')}
            className={cn(
              'flex items-center',
              // The same band as every other toolbar button group, not a panel.
              'xl:pointer-events-auto xl:h-11 xl:gap-0.5 xl:rounded-full xl:bg-surface-band xl:p-0.5',
              styles.historyControls
            )}
          >
            <Button
              type='button'
              size='icon-sm'
              variant='ghost'
              aria-label={t('undo')}
              title={t('undoShortcut')}
              className={historyButtonClassName}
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
              className={historyButtonClassName}
              disabled={disabled || !history?.canRedo}
              onClick={history?.redo}
            >
              <IconArrowForwardUp aria-hidden />
            </Button>
          </div>
          {runAction ? (
            // A pill beside history over the canvas.
            <div className={cn('contents xl:pointer-events-auto xl:flex', styles.floatingRun)}>{runAction}</div>
          ) : null}

          <div
            className={cn(
              'flex min-h-(--page-header-control-size) min-w-0 items-center justify-between gap-2 lg:gap-3',
              // Every control here carries its own background, so over the canvas the group needs none.
              'xl:pointer-events-auto xl:ml-auto xl:h-11',
              styles.floatingControls,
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
          <WorkspaceSearchSlot className='hidden shrink-0 lg:block xl:hidden' />
        </header>
        <PageContent
          className={cn(
            'pt-(--workflow-workspace-gap)',
            // The canvas fills the rest of the screen, so the page adds no padding of its own around it.
            yamlOpen ? cn('min-h-0 pb-(--workflow-workspace-gap)', styles.yamlContent) : 'pt-0 pb-0'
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
        {/* A phone has what the editor is used for most at hand: the tools of the canvas, then a test, then Save. */}
        <PageActionBar
          page='/automations/workflows/[id]'
          label={t('editorLabel')}
        >
          <PageBarSlot ref={setSection} />
          <PageBarSlot ref={setTest} />
          <PageBarSlot ref={setHeading} />
        </PageActionBar>
      </div>
    </PageBarPlacesContext>
  )
}

const historyButtonClassName = 'rounded-full max-lg:size-11 xl:size-10'

/** Visual or YAML. It says which view is open, so it is a neutral pill like the toolbar controls beside it. */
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
  const mode = yamlOpen ? 'yaml' : 'visual'
  return (
    <SegmentedControl
      aria-label={t('mode')}
      look='view'
      value={mode}
      disabled={disabled}
      options={[
        { value: 'visual', label: t('visualMode') },
        { value: 'yaml', label: t('yamlMode') }
      ]}
      onValueChange={next => {
        if (next !== mode) onToggleYaml()
      }}
      // The options fill the pill, whose height is that of its neighbours. On touch screens they can be hit past it.
      className="hidden h-(--page-header-control-visual-size) flex-nowrap lg:inline-flex [&_[role=radio]]:min-h-0 touch:[&_[role=radio]]:after:absolute touch:[&_[role=radio]]:after:inset-x-0 touch:[&_[role=radio]]:after:-inset-y-2 touch:[&_[role=radio]]:after:content-['']"
    />
  )
}
