'use client'

import { useMemo, useState } from 'react'
import { IconLogout } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { EditorFormContext } from '@/components/ui/editor-form-context'
import { RowActionButton } from '@/components/ui/row-actions'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { useFormatters } from '@/lib/use-formatters'
import {
  revokeAccountSessionsAction,
  revokeSelectedAccountSessionsAction
} from '@/server/users/actions/revoke-account-sessions-action'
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

type SessionsTranslator = ReturnType<typeof useTranslations<'settingsSecurity.sessions'>>

const sessionLabel = (t: SessionsTranslator, session: AccountSession) =>
  t('label', { browser: session.browser, os: session.operatingSystem })

/** What the confirmation dialog signs out: every session, one row, or the selected rows (never the current one). */
type SignOutTarget =
  { kind: 'all' } | { kind: 'one'; session: AccountSession } | { kind: 'selected'; sessions: AccountSession[] }

const signOutCopy = (t: SessionsTranslator, target: SignOutTarget | null, isAdminView: boolean) => {
  if (target?.kind === 'all') {
    return {
      title: isAdminView ? t('confirm.allTitle') : t('confirm.othersTitle'),
      description: isAdminView ? t('confirm.allDescription') : t('confirm.othersDescription'),
      confirmLabel: isAdminView ? t('signOutAll') : t('signOutOthers')
    }
  }
  if (target?.kind === 'selected') {
    return {
      title: t('confirm.selectedTitle', { count: target.sessions.length }),
      description: t('confirm.selectedDescription'),
      confirmLabel: t('confirm.selectedConfirm')
    }
  }
  return {
    title: target ? t('confirm.oneTitle', { session: sessionLabel(t, target.session) }) : t('confirm.thisSessionTitle'),
    description: t('confirm.oneDescription'),
    confirmLabel: t('signOutSession')
  }
}

const sessionColumns = (t: SessionsTranslator): DataGridColumnDef<AccountSession>[] => [
  {
    id: 'browser',
    accessorFn: session => sessionLabel(t, session),
    header: t('columns.browser'),
    size: 280,
    enableHiding: false,
    meta: { compactSlot: 'title', label: t('columns.browser') },
    cell: ({ row }) => (
      <div className='flex min-w-0 items-center gap-2'>
        <span className='truncate font-medium'>{sessionLabel(t, row.original)}</span>
        {row.original.current ? <Badge className='shrink-0'>{t('current')}</Badge> : null}
      </div>
    )
  },
  {
    accessorKey: 'signedInAt',
    header: t('columns.signedIn'),
    size: 176,
    meta: { compactSlot: 'details', label: t('columns.signedIn'), showCompactLabel: true },
    cell: ({ row }) => <DataGridTime value={row.original.signedInAt} />
  },
  {
    accessorKey: 'lastActiveAt',
    header: t('columns.lastActive'),
    size: 176,
    meta: { compactSlot: 'details', label: t('columns.lastActive'), showCompactLabel: true },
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
  const t = useTranslations('settingsSecurity.sessions')
  const formatters = useFormatters()
  const failureText = useFailureText()
  const router = useRouter()
  const columns = useMemo(() => sessionColumns(t), [t])
  const [target, setTarget] = useState<SignOutTarget | null>(null)
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const isAdminView = userId !== undefined
  const bulkLabel = isAdminView ? t('signOutAll') : t('signOutOthers')
  const dialogCopy = signOutCopy(t, target, isAdminView)
  const {
    rows: visibleSessions,
    searchItems,
    focusRow
  } = useLocalGridSearch(
    sessions,
    search,
    session => ({
      key: session.id,
      title: sessionLabel(t, session),
      detail: session.current ? t('current') : t('signedInAt', { time: formatters.dateTime(session.signedInAt) }),
      keywords: sessionLabel(t, session)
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
        items =>
          revokeSelectedAccountSessionsAction(
            items.map(session => session.id),
            userId ?? undefined
          ),
        { successTitle: t('signedOut', { count: targets.length }), failureTitle: t('someFailed') }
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
      if (count) toast({ title: t('signedOut', { count }), variant: 'success' })
    } catch (failure) {
      setError(failureText.message(failure))
    } finally {
      setPending(false)
    }
  }

  return (
    <EditorFormContext.Provider value={false}>
      <DataGridWorkspace
        sectionTitle={t('title')}
        search={{
          value: searchDraft,
          applied: search,
          locallyByDefault: true,
          scope: 'sessions',
          placeholder: t('searchPlaceholder'),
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
              {t('signOutSelected', { count: selectedSessions.length })}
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
          columns={columns}
          data={visibleSessions}
          virtualized={{ label: t('gridLabel'), resetKey: search }}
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
              title={t('empty.title')}
              description={t('empty.description')}
            />
          }
          rowQuickAction={row =>
            row.original.current ? null : (
              <RowActionButton
                label={t('signOutSession')}
                disabled={pending}
                onClick={() => setTarget({ kind: 'one', session: row.original })}
              >
                <IconLogout className='size-4' />
              </RowActionButton>
            )
          }
          rowContextMenu={row => {
            if (row.original.current) return null
            const hasBulkSelection = selectedIds.has(row.original.id) && selectedSessions.length > 1
            return (
              <>
                {hasBulkSelection ? (
                  <>
                    <ContextMenuItem
                      disabled={pending}
                      onSelect={confirmSelected}
                    >
                      <IconLogout className='size-4' />
                      {t('signOutSelected', { count: selectedSessions.length })}
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                  </>
                ) : null}
                <ContextMenuItem
                  disabled={pending}
                  onSelect={() => setTarget({ kind: 'one', session: row.original })}
                >
                  <IconLogout className='size-4' />
                  {t('signOutSession')}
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
        pendingLabel={t('signingOut')}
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
