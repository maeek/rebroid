'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'

/** The account a virtual machine belongs to, of those that can own one. */
export const OwnerSelect = ({
  accounts,
  value,
  disabled = false,
  onChange
}: {
  accounts: readonly VirtualMachineAccount[]
  value: string
  disabled?: boolean
  onChange: (id: string) => void
}) => {
  const t = useTranslations('virtualMachines.admin.adopt')
  const candidates = accounts.filter(account => account.canOwn)
  return (
    <FormField
      layout='vertical'
      label={t('owner')}
      description={t('ownerDescription')}
      required
    >
      <Select
        value={value}
        disabled={disabled || candidates.length === 0}
        onValueChange={onChange}
      >
        <SelectTrigger className='w-full'>
          <SelectValue placeholder={candidates.length === 0 ? t('ownerEmpty') : t('ownerPlaceholder')} />
        </SelectTrigger>
        <SelectContent>
          {candidates.map(account => (
            <SelectItem
              key={account.id}
              value={account.id}
            >
              {account.name === account.username ? account.name : `${account.name} (${account.username})`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  )
}
