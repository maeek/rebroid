'use client'

import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { sendBff } from '@/lib/http/bff'
import { rdpInfoQuery, rdpRoute } from './use-rdp-info'
import type { RdpAddress } from '@rebroid/core/virtual-machines/console'

type RdpAddressDialogProps = {
  hostId: string
  uuid: string
  /** The address in use now, or null while the ones the host finds are used. */
  stored: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved?: () => void
}

/** Where a guest answers Remote Desktop, for an administrator. */
export const RdpAddressDialog = ({ open, onOpenChange, ...form }: RdpAddressDialogProps) => (
  <ResponsiveDialog
    open={open}
    onOpenChange={onOpenChange}
  >
    <ResponsiveDialogContent dialogClassName='max-w-md'>
      <ResponsiveDialogBody>
        <AddressForm
          {...form}
          close={() => onOpenChange(false)}
        />
      </ResponsiveDialogBody>
    </ResponsiveDialogContent>
  </ResponsiveDialog>
)

const AddressForm = ({
  hostId,
  uuid,
  stored,
  close,
  onSaved
}: Pick<RdpAddressDialogProps, 'hostId' | 'uuid' | 'stored' | 'onSaved'> & { close: () => void }) => {
  const t = useTranslations('virtualMachines.console.remote.address')
  const failure = useFailureText()
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()

  const save = async (address: string | null) => {
    setPending(true)
    setError(undefined)
    try {
      await sendBff<RdpAddress>(`${rdpRoute(hostId, uuid)}/address`, { address }, 'PATCH')
      // Whether the guest has an address now depends on more than this one.
      await queryClient.invalidateQueries({ queryKey: rdpInfoQuery(hostId, uuid).queryKey })
      close()
      onSaved?.()
    } catch (caught) {
      setError(failure.message(caught))
    } finally {
      setPending(false)
    }
  }

  return (
    <form
      className='grid gap-4'
      onSubmit={event => {
        event.preventDefault()
        void save(input.current?.value.trim() ?? '')
      }}
    >
      <DialogHeader>
        <ResponsiveDialogTitle>{t('title')}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
      </DialogHeader>
      <FormField
        layout='vertical'
        label={t('label')}
        error={error}
      >
        <Input
          ref={input}
          required
          autoComplete='off'
          spellCheck={false}
          maxLength={45}
          defaultValue={stored ?? ''}
        />
      </FormField>
      <DialogActions
        leading={
          stored === null ? null : (
            <Button
              type='button'
              variant='ghost'
              disabled={pending}
              onClick={() => void save(null)}
            >
              {t('useFound')}
            </Button>
          )
        }
        submitLabel={t('save')}
        pending={pending}
      />
    </form>
  )
}
