'use client'

import { MultiSelectCombobox, type MultiSelectComboboxOption } from '@/components/ui/multi-select-combobox'
import type { UserGroupOption } from '@/shared/contracts/auth-user'

export const GroupMembershipPicker = ({
  groups,
  selectedGroupIds,
  onChange,
  disabled = false,
  ...field
}: {
  groups: UserGroupOption[]
  selectedGroupIds: string[]
  onChange: (groupIds: string[]) => void
  disabled?: boolean
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}) => {
  const options: MultiSelectComboboxOption[] = groups.map(group => ({
    value: group.id,
    label: group.name,
    description: group.description
  }))

  return (
    <div className='grid w-full min-w-0 gap-3'>
      <MultiSelectCombobox
        className='max-h-40 overflow-y-auto transform-gpu'
        {...field}
        disabled={disabled}
        value={selectedGroupIds}
        options={options}
        placeholder='Search and add groups'
        emptyLabel='No groups match your search.'
        onValueChange={onChange}
      />
      <p
        className='text-xs text-foreground-muted'
        aria-live='polite'
      >
        {`${selectedGroupIds.length} of ${groups.length} groups selected`}
      </p>
    </div>
  )
}
