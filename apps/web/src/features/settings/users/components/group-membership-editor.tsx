'use client'

import { useRef, useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { fieldValuesEqual } from '@/components/ui/field-changes'
import { FormField } from '@/components/ui/form-field'
import { useReorderFeedback } from '@/hooks/use-reorder-feedback'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { GroupMembershipGrid, type Membership } from './group-membership-grid'
import { GroupMembershipPicker } from './group-membership-picker'
import type { UserGroup } from '@/shared/contracts/auth-user'

type MembershipProps = {
  groups: UserGroup[]
  selectedGroupIds: string[]
  onChange: (ids: string[]) => void
  disabled?: boolean
}

export const GroupMembershipDialog = ({
  groups,
  selectedGroupIds,
  onChange,
  disabled,
  label = 'Edit membership'
}: MembershipProps & { label?: string }) => {
  const titleRef = useRef<HTMLHeadingElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [selection, setSelection] = useState<string[]>([])
  return (
    <>
      <Button
        type='button'
        variant='secondary'
        ref={triggerRef}
        disabled={disabled}
        onClick={() => {
          setSelection([...selectedGroupIds])
          setOpen(true)
        }}
      >
        <IconPlus className='size-4' />
        {label}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
      >
        <DialogContent
          data-editor-dialog=''
          initialFocus={titleRef}
          finalFocus={triggerRef}
          className='sm:max-w-xl'
        >
          <DialogHeader>
            <DialogTitle
              ref={titleRef}
              tabIndex={-1}
            >
              Edit group membership
            </DialogTitle>
            <DialogDescription>
              Choose groups for this user. You can adjust their priority in the Groups tab.
            </DialogDescription>
          </DialogHeader>
          <FormField
            layout='vertical'
            label='Groups'
            modified={!fieldValuesEqual(selection, selectedGroupIds)}
            description='Removing every group restores the default group. Choose Save User to apply membership changes to this account.'
          >
            <GroupMembershipPicker
              groups={groups}
              selectedGroupIds={selection}
              onChange={setSelection}
              disabled={disabled}
            />
          </FormField>
          <DialogFooter>
            <Button
              type='button'
              variant='ghost'
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type='button'
              disabled={disabled}
              onClick={() => {
                onChange(selection)
                setOpen(false)
              }}
            >
              Apply membership
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export const GroupMembershipEditor = ({
  groups,
  selectedGroupIds,
  onChange,
  disabled = false,
  loading = false
}: MembershipProps & { loading?: boolean }) => {
  const reorderRef = useRef<HTMLDivElement>(null)
  const { reportMove, announcement } = useReorderFeedback(reorderRef)
  const [search, setSearch] = useState('')
  const query = search.trim().toLowerCase()
  const groupsById = new Map(groups.map(group => [group.id, group]))
  const memberships = selectedGroupIds.map((id, index): Membership => ({
    id,
    group: groupsById.get(id),
    priority: index + 1
  }))
  const { rows, searchItems, focusRow } = useLocalGridSearch(
    memberships,
    search,
    row => ({
      key: row.id,
      title: row.group?.name ?? row.id,
      detail: row.group?.description ?? ''
    }),
    () => setSearch('')
  )
  const move = (id: string, offset: number) => {
    const index = selectedGroupIds.indexOf(id)
    const next = [...selectedGroupIds]
    if (index < 0 || index + offset < 0 || index + offset >= next.length) return
    const moving = next[index]
    next[index] = next[index + offset]
    next[index + offset] = moving
    onChange(next)
    reportMove(id, groupsById.get(id)?.name ?? id, index + offset + 1)
  }
  return (
    <div
      ref={reorderRef}
      className='grid min-w-0 gap-4'
    >
      <span
        className='sr-only'
        role='status'
      >
        {announcement}
      </span>
      <p
        className='text-sm text-foreground-muted'
        aria-live='polite'
      >
        {selectedGroupIds.length} assigned {selectedGroupIds.length === 1 ? 'group' : 'groups'}. Changes apply when you
        save.
      </p>
      <DataGridWorkspace
        search={{
          value: search,
          locallyByDefault: true,
          placeholder: 'Search assigned groups',
          items: searchItems,
          onChange: setSearch,
          onSubmit: () => undefined
        }}
        disabled={loading || disabled}
        actions={
          <GroupMembershipDialog
            groups={groups}
            selectedGroupIds={selectedGroupIds}
            onChange={onChange}
            disabled={disabled || loading}
          />
        }
      >
        <GroupMembershipGrid
          disabled={disabled}
          membershipCount={selectedGroupIds.length}
          onMove={move}
          onRemove={id => onChange(selectedGroupIds.filter(value => value !== id))}
          data={rows}
          virtualized={{ label: 'Assigned groups', resetKey: query }}
          focusRow={focusRow}
          getRowId={row => row.id}
          loading={loading && { rowCount: 3 }}
          emptyState={
            <DataGridEmptyState
              artwork='accounts'
              title='No groups assigned'
              description='Use Edit membership to assign groups and grant access.'
            />
          }
        />
      </DataGridWorkspace>
    </div>
  )
}
