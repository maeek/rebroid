'use client'

import { useState } from 'react'
import { IconLogout } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { EditorFormContext } from '@/components/ui/editor-form-context'
import { RowActionButton } from '@/components/ui/row-actions'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { revokeAccountSessionsAction } from '@/server/users/actions/revoke-account-sessions-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import type { AccountSession } from '@/shared/contracts/account-session'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const sessionLabel = (session: AccountSession) => `${session.browser} on ${session.operatingSystem}`

/** What the confirmation dialog signs out: every session, one row, or the selected rows (never the current one). */
type SignOutTarget =
  { kind: 'all' } | { kind: 'one'; session: AccountSession } | { kind: 'selected'; sessions: AccountSession[] }

const signOutCopy = (target: SignOutTarget | null, bulkLabel: string, bulkTarget: string) => {
  if (target?.kind === 'all') {
    return {
      title: `${bulkLabel}?`,
      description: `${bulkTarget} will return to sign-in and their Android viewers will disconnect.`,
      confirmLabel: bulkLabel
    }
  }
  if (target?.kind === 'selected') {
    return {
      title: `Sign out ${target.sessions.length} sessions?`,
      description: 'These browsers will return to sign-in and their Android viewers will disconnect.',
      confirmLabel: 'Sign out sessions'
    }
  }
  return {
    title: `Sign out ${target ? sessionLabel(target.session) : 'this session'}?`,
    description: 'This browser will return to sign-in and its Android viewers will disconnect.',
    confirmLabel: 'Sign out session'
  }
}

const sessionColumns: DataGridColumnDef<AccountSession>[] = [
  {
    id: 'browser',
    accessorFn: sessionLabel,
    header: 'Browser',
    size: 280,
    enableHiding: false,
    meta: { compactSlot: 'title', label: 'Browser' },
    cell: ({ row }) => (
      <div className='flex min-w-0 flex-wrap items-center gap-2'>
        <span className='font-medium'>{sessionLabel(row.original)}</span>
        {row.original.current ? <Badge>This session</Badge> : null}
      </div>
    )
  },
  {
    accessorKey: 'signedInAt',
    header: 'Signed in',
    size: 176,
    meta: { compactSlot: 'details', label: 'Signed in', showCompactLabel: true },
    cell: ({ row }) => <DataGridTime value={row.original.signedInAt} />
  },
  {
    accessorKey: 'lastActiveAt',
    header: 'Last active',
    size: 176,
    meta: { compactSlot: 'details', label: 'Last active', showCompactLabel: true },
    cell: ({ row }) => <DataGridTime value={row.original.lastActiveAt} />
  }
]

export const AccountSessionsSection = ({
  sessions = [],
  userId,
  loading = false
}: {
  sessions?: AccountSession[]
  userId?: string | null
  loading?: boolean
}) => {
  const failureText = useFailureText()
  const router = useRouter()
  const [target, setTarget] = useState<SignOutTarget | null>(null)
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const isAdminView = userId !== undefined
  const bulkLabel = isAdminView ? 'Sign out all sessions' : 'Sign out other sessions'
  const bulkTarget = isAdminView ? 'All browsers signed in to this account' : 'Your other browsers'
  const dialogCopy = signOutCopy(target, bulkLabel, bulkTarget)
  const {
    rows: visibleSessions,
    searchItems,
    focusRow
  } = useLocalGridSearch(
    sessions,
    search,
    session => ({
      key: session.id,
      title: sessionLabel(session),
      detail: session.current ? 'This session' : 'Signed in ' + session.signedInAt,
      keywords: sessionLabel(session)
    }),
    () => {
      setSearch('')
      setSearchDraft('')
    }
  )
  // Select from the rows on screen: a session hidden by search leaves the selection and is never signed out with it.
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(visibleSessions)
  const selectedSessions = visibleSessions.filter(session => !session.current && selectedIds.has(session.id))
  const confirmSelected = () =>
    setTarget(
      selectedSessions.length === 1
        ? { kind: 'one', session: selectedSessions[0] }
        : { kind: 'selected', sessions: selectedSessions }
    )

  const revokeSelected = async (targets: AccountSession[]) => {
    setPending(true)
    try {
      const { succeededIds } = await runBulkAction(
        failureText,
        targets,
        session => revokeAccountSessionsAction({ userId: userId ?? undefined, sessionId: session.id }),
        { successTitle: `${targets.length} sessions signed out`, failureTitle: 'Some sessions could not be signed out' }
      )
      deselect(succeededIds)
      setTarget(null)
      router.refresh()
    } finally {
      setPending(false)
    }
  }

  const revoke = async () => {
    if (!target || pending || loading) return
    if (target.kind === 'selected') return revokeSelected(target.sessions)
    const session = target.kind === 'one' ? target.session : null
    setPending(true)
    setError(undefined)
    try {
      const count = unwrapActionResult(
        await revokeAccountSessionsAction({ userId: userId ?? undefined, sessionId: session?.id ?? null })
      )
      if (session) deselect(new Set([session.id]))
      setTarget(null)
      router.refresh()
      if (count)
        toast({ title: count === 1 ? 'Session signed out' : `${count} sessions signed out`, variant: 'success' })
    } catch (failure) {
      setError(failureText.message(failure))
    } finally {
      setPending(false)
    }
  }

  return (
    <EditorFormContext.Provider value={false}>
      <DataGridWorkspace
        sectionTitle='Active sessions'
        search={{
          value: searchDraft,
          applied: search,
          locallyByDefault: true,
          scope: 'sessions',
          placeholder: 'Search sessions',
          items: searchItems,
          onChange: setSearchDraft,
          onSubmit: setSearch
        }}
        disabled={loading}
        selection={{
          count: selectedSessions.length,
          actions: (
            <Button
              type='button'
              variant='secondary'
              disabled={pending || selectedSessions.length === 0}
              onClick={confirmSelected}
            >
              Sign out selected ({selectedSessions.length})
            </Button>
          )
        }}
        actions={
          <Button
            type='button'
            variant='secondary'
            disabled={pending || !sessions.some(session => !session.current)}
            onClick={() => setTarget({ kind: 'all' })}
          >
            {bulkLabel}
          </Button>
        }
      >
        <DataGrid
          columns={sessionColumns}
          data={visibleSessions}
          virtualized={{ label: 'Account sessions', resetKey: search }}
          focusRow={focusRow}
          getRowId={session => session.id}
          unfilteredCount={sessions.length}
          selection={{
            disabled: loading || pending,
            canSelectId: id => !sessions.some(session => session.id === id && session.current),
            selectedIds,
            onSelectedIdsChange: setSelectedIds
          }}
          minWidth='36rem'
          loading={loading ? { rowCount: 1 } : false}
          emptyState={
            <DataGridEmptyState
              artwork='accounts'
              title='No active sessions'
              description='New sign-ins will appear here.'
            />
          }
          rowQuickAction={row =>
            row.original.current ? null : (
              <RowActionButton
                label='Sign out session'
                disabled={pending}
                onClick={() => setTarget({ kind: 'one', session: row.original })}
              >
                <IconLogout className='size-4' />
              </RowActionButton>
            )
          }
          rowContextMenu={row => {
            const hasBulkSelection = selectedIds.has(row.original.id) && selectedSessions.length > 1
            return (
              <>
                {hasBulkSelection ? (
                  <ContextMenuItem
                    disabled={pending}
                    onSelect={confirmSelected}
                  >
                    <IconLogout className='size-4' />
                    Sign out selected ({selectedSessions.length})
                  </ContextMenuItem>
                ) : null}
                <ContextMenuItem
                  disabled={pending || row.original.current}
                  onSelect={() => setTarget({ kind: 'one', session: row.original })}
                >
                  <IconLogout className='size-4' />
                  Sign out session
                </ContextMenuItem>
              </>
            )
          }}
        />
      </DataGridWorkspace>
      <ConfirmMutationDialog
        open={target !== null}
        title={dialogCopy.title}
        description={dialogCopy.description}
        confirmLabel={dialogCopy.confirmLabel}
        pendingLabel='Signing out…'
        pending={pending}
        error={error}
        onConfirm={() => void revoke()}
        onOpenChange={open => {
          if (!open) {
            setTarget(null)
            setError(undefined)
          }
        }}
      />
    </EditorFormContext.Provider>
  )
}
