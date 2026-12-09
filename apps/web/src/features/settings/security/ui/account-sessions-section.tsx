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
import { toast } from '@/hooks/use-toast'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { revokeAccountSessionsAction } from '@/server/users/actions/revoke-account-sessions-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import type { AccountSession } from '@/shared/contracts/account-session'
import type { ColumnDef } from '@tanstack/react-table'

const sessionLabel = (session: AccountSession) => `${session.browser} on ${session.operatingSystem}`

const sessionColumns: ColumnDef<AccountSession>[] = [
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
    cell: ({ row }) => (
      <DateTimeValue
        value={row.original.signedInAt}
        compact
      />
    )
  },
  {
    accessorKey: 'lastActiveAt',
    header: 'Last active',
    size: 176,
    meta: { compactSlot: 'details', label: 'Last active', showCompactLabel: true },
    cell: ({ row }) => (
      <DateTimeValue
        value={row.original.lastActiveAt}
        compact
      />
    )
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
  const router = useRouter()
  const [selection, setSelection] = useState<AccountSession | 'all' | null>(null)
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const isAdminView = userId !== undefined
  const bulkLabel = isAdminView ? 'Sign out all sessions' : 'Sign out other sessions'
  const bulkTarget = isAdminView ? 'All browsers signed in to this account' : 'Your other browsers'
  const selectedSession = selection === 'all' ? null : selection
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

  const revoke = async () => {
    if (!selection || pending || loading) return
    setPending(true)
    setError(undefined)
    try {
      const count = unwrapActionResult(
        await revokeAccountSessionsAction({ userId: userId ?? undefined, sessionId: selectedSession?.id ?? null })
      )
      setSelection(null)
      router.refresh()
      if (count)
        toast({ title: count === 1 ? 'Session signed out' : `${count} sessions signed out`, variant: 'success' })
    } catch (failure) {
      setError(getDisplayErrorMessage(failure))
    } finally {
      setPending(false)
    }
  }

  return (
    <EditorFormContext.Provider value={false}>
      <DataGridWorkspace
        sectionTitle='Active sessions'
        disabled={loading}
        search={searchDraft}
        appliedSearch={search}
        searchLocallyByDefault
        searchPlaceholder='Search sessions'
        searchItems={searchItems}
        onSearchChange={setSearchDraft}
        onSearch={setSearch}
        actions={
          <Button
            type='button'
            variant='secondary'
            disabled={pending || !sessions.some(session => !session.current)}
            onClick={() => setSelection('all')}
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
                onClick={() => setSelection(row.original)}
              >
                <IconLogout className='size-4' />
              </RowActionButton>
            )
          }
          rowContextMenu={row => (
            <ContextMenuItem
              disabled={pending || row.original.current}
              onSelect={() => setSelection(row.original)}
            >
              <IconLogout className='size-4' />
              Sign out session
            </ContextMenuItem>
          )}
        />
      </DataGridWorkspace>
      <ConfirmMutationDialog
        open={selection !== null}
        title={
          selection === 'all'
            ? `${bulkLabel}?`
            : `Sign out ${selectedSession ? sessionLabel(selectedSession) : 'this session'}?`
        }
        description={
          selection === 'all'
            ? `${bulkTarget} will return to sign-in and their Android viewers will disconnect.`
            : 'This browser will return to sign-in and its Android viewers will disconnect.'
        }
        confirmLabel={selection === 'all' ? bulkLabel : 'Sign out session'}
        pendingLabel='Signing out…'
        pending={pending}
        error={error}
        onConfirm={() => void revoke()}
        onOpenChange={open => {
          if (!open) {
            setSelection(null)
            setError(undefined)
          }
        }}
      />
    </EditorFormContext.Provider>
  )
}
