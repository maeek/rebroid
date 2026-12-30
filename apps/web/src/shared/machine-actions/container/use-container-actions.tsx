'use client'

import {
  IconAppWindow,
  IconArrowsMaximize,
  IconClockStop,
  IconPalette,
  IconPlayerPlay,
  IconPlayerStop,
  IconRestore,
  IconTrash
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import {
  containerWorkspaceHref,
  containerWorkspaceKeepsFiles,
  containerWorkspaceSwitch,
  containerWorkspaceViewerHref
} from '@/shared/model/machines/container-workspace'
import { useIsBusyMachine } from '@/shared/model/workflows/busy-machines'
import {
  machineActionGroups,
  type MachineActionOptions,
  type MachineActions
} from '@/shared/ui/machine-actions/machine-action'
import { useMachineDialog } from '@/shared/ui/machine-actions/use-machine-dialog'
import { ContainerColorDialog } from './container-color-dialog'
import { DeleteWorkspaceDialog } from './delete-workspace-dialog'
import { IdleLimitDialog } from './idle-limit-dialog'
import { ResetHomeDialog } from './reset-home-dialog'
import { StopWorkspaceDialog } from './stop-workspace-dialog'
import { useWorkspaceAnswer, useWorkspaceSwitch } from './use-workspace-switch'
import type { ContainerActionTarget, ContainerWorkspace } from '@/shared/contracts/container-workspaces'
import type { ContainerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'

type ContainerDialog = 'stop' | 'idleLimit' | 'color' | 'reset' | 'delete'

type ContainerActionOptions = MachineActionOptions & {
  /** False where the page knows that a start would be refused, such as for a template the account lost. */
  startable?: boolean
}

/**
 * What an account can do with a container: start, stop, when it stops by itself, the color of its icon, its saved
 * files and its end. `ask` opens one of the dialogs from elsewhere on a page, and `run` starts or stops at once.
 */
export const useContainerActions = ({
  onStartRefused,
  onChanged,
  onDeleted
}: {
  /** Takes the refusal of a start. Without it a message says so. */
  onStartRefused?: (workspace: ContainerActionTarget, error: ActionError) => void
  /** Hears of every change that the orchestrator took, a delete included. */
  onChanged?: (workspace: ContainerWorkspace) => void
  /** The orchestrator took the request and deletes the container now. */
  onDeleted?: (workspace: ContainerWorkspace) => void
} = {}): MachineActions<ContainerActionTarget, ContainerWorkspaceAbilities, ContainerActionOptions> & {
  ask: (dialog: ContainerDialog, workspace: ContainerActionTarget) => void
  run: ReturnType<typeof useWorkspaceSwitch<ContainerActionTarget>>['run']
  pendingOf: ReturnType<typeof useWorkspaceSwitch<ContainerActionTarget>>['pendingOf']
} => {
  const t = useTranslations('containerWorkspaces')
  const tActions = useTranslations('sharedUi.machineActions')
  const failureText = useFailureText()
  const { shown, open, setOpen, show } = useMachineDialog<ContainerDialog, ContainerActionTarget>()
  const isBusyMachine = useIsBusyMachine()
  const updatePages = useWorkspaceAnswer()
  const answer = (workspace: ContainerWorkspace) => {
    updatePages(workspace)
    onChanged?.(workspace)
  }
  const { run, pendingOf } = useWorkspaceSwitch<ContainerActionTarget>({
    onAnswer: answer,
    onFailure: (workspace, action, error) => {
      if (action !== 'stop' && onStartRefused) {
        onStartRefused(workspace, error)
        return
      }
      const { name } = workspace
      failureText.toast(
        action === 'stop' ? t('actions.stopFailed', { name }) : t('actions.startFailed', { name }),
        new ActionResultError(error)
      )
    }
  })

  const switchOf = (
    workspace: ContainerActionTarget,
    { operate }: ContainerWorkspaceAbilities,
    { startable = true }: ContainerActionOptions
  ) => {
    const change = operate ? containerWorkspaceSwitch(workspace) : null
    // Without its template it cannot start. Its page says so.
    return change === 'start' && !(startable && workspace.template) ? null : change
  }
  const stop = (workspace: ContainerActionTarget) => {
    const interrupts = isBusyMachine({ kind: 'container-workspace', id: workspace.id })
    if (containerWorkspaceKeepsFiles(workspace) && !interrupts) void run(workspace, 'stop')
    else show('stop', workspace)
  }

  return {
    ask: show,
    run,
    pendingOf,
    primaryFor: (workspace, abilities, options = {}) => {
      const change = switchOf(workspace, abilities, options)
      const pending = pendingOf(workspace.id)
      if (change === 'start')
        return {
          id: 'start',
          label: t('actions.start'),
          icon: IconPlayerPlay,
          variant: 'primary',
          pending: pending === 'start',
          pendingLabel: t('actions.starting'),
          disabled: pending !== undefined,
          onSelect: () => void run(workspace, 'start')
        }
      if (change === 'stop')
        return {
          id: 'stop',
          label: t('actions.stop'),
          icon: IconPlayerStop,
          variant: 'secondary',
          pending: pending === 'stop',
          pendingLabel: t('actions.stopping'),
          disabled: pending !== undefined,
          onSelect: () => stop(workspace)
        }
      return null
    },
    groupsFor: (workspace, abilities, options = {}) => {
      const { id, state } = workspace
      const { page = false } = options
      const change = switchOf(workspace, abilities, options)
      const busy = pendingOf(id) !== undefined
      return machineActionGroups({
        open: page
          ? []
          : [
              { id: 'open', label: tActions('open'), icon: IconAppWindow, href: containerWorkspaceHref(id) },
              state === 'running' &&
                abilities.open && {
                  id: 'openFullPage',
                  label: tActions('openFullPage'),
                  icon: IconArrowsMaximize,
                  href: containerWorkspaceViewerHref(id)
                }
            ],
        power: [
          change === 'start' &&
            !page && {
              id: 'start',
              label: t('actions.start'),
              icon: IconPlayerPlay,
              disabled: busy,
              onSelect: () => void run(workspace, 'start')
            },
          change === 'start' &&
            containerWorkspaceKeepsFiles(workspace) && {
              id: 'startClean',
              label: t('actions.startClean'),
              icon: IconPlayerPlay,
              disabled: busy,
              onSelect: () => void run(workspace, 'startClean')
            },
          change === 'stop' &&
            !page && {
              id: 'stop',
              label: t('actions.stop'),
              icon: IconPlayerStop,
              disabled: busy,
              onSelect: () => stop(workspace)
            }
        ],
        edit: [
          abilities.changeIdleLimit && {
            id: 'idleLimit',
            label: t('idleLimit.action'),
            icon: IconClockStop,
            onSelect: () => show('idleLimit', workspace)
          },
          abilities.operate && {
            id: 'color',
            label: t('color.action'),
            icon: IconPalette,
            onSelect: () => show('color', workspace)
          }
        ],
        danger: [
          abilities.operate &&
            state === 'stopped' &&
            workspace.keepsHome && {
              id: 'reset',
              label: t('reset.action'),
              icon: IconRestore,
              disabled: busy,
              onSelect: () => show('reset', workspace)
            },
          abilities.operate && {
            id: 'delete',
            label: t('actions.delete'),
            icon: IconTrash,
            disabled: state === 'removing',
            onSelect: () => show('delete', workspace)
          }
        ]
      })
    },
    dialogs: shown && (
      <ContainerDialogs
        key={shown.key}
        dialog={shown.id}
        workspace={shown.machine}
        open={open}
        onOpenChange={setOpen}
        stopping={pendingOf(shown.machine.id) !== undefined}
        onStop={() => void run(shown.machine, 'stop').then(() => setOpen(false))}
        onAnswer={answer}
        onDeleted={removed => {
          setOpen(false)
          answer(removed)
          toast({ title: t('delete.started', { name: removed.name }), variant: 'info' })
          onDeleted?.(removed)
        }}
      />
    )
  }
}

const ContainerDialogs = ({
  dialog,
  workspace,
  open,
  onOpenChange,
  stopping,
  onStop,
  onAnswer,
  onDeleted
}: {
  dialog: ContainerDialog
  workspace: ContainerActionTarget
  open: boolean
  onOpenChange: (open: boolean) => void
  stopping: boolean
  onStop: () => void
  onAnswer: (workspace: ContainerWorkspace) => void
  onDeleted: (workspace: ContainerWorkspace) => void
}) => {
  const about = { workspace, open, onOpenChange }
  switch (dialog) {
    case 'stop':
      return (
        <StopWorkspaceDialog
          {...about}
          pending={stopping}
          onConfirm={onStop}
        />
      )
    case 'idleLimit':
      return (
        <IdleLimitDialog
          {...about}
          onSaved={onAnswer}
        />
      )
    case 'color':
      return (
        <ContainerColorDialog
          {...about}
          onSaved={onAnswer}
        />
      )
    case 'reset':
      return (
        <ResetHomeDialog
          {...about}
          onReset={onAnswer}
        />
      )
    case 'delete':
      return (
        <DeleteWorkspaceDialog
          {...about}
          onDeleted={onDeleted}
        />
      )
  }
}
