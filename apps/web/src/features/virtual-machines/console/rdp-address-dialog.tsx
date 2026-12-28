'use client'

import { useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { useAction } from '@/hooks/use-action'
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

const AddressForm = ({
  hostId,
  uuid,
  stored,
  close,
  onSaved
}: Pick<RdpAddressDialogProps, 'hostId' | 'uuid' | 'stored' | 'onSaved'> & { close: () => void }) => {
  const t = useTranslations('virtualMachines.console.remote.address')
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const { run, pending, failure } = useAction()

  const save = (address: string | null) =>
    run(async () => {
      await sendBff<RdpAddress>(`${rdpRoute(hostId, uuid)}/address`, { address }, 'PATCH')
      // Whether the guest has an address now depends on more than this one.
      await queryClient.invalidateQueries({ queryKey: rdpInfoQuery(hostId, uuid).queryKey })
      close()
      onSaved?.()
    })

  return (
    <DialogForm
      browserValidation
      submitLabel={t('save')}
      pending={pending}
      failed={failure !== null}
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
      onSubmit={() => void save(input.current?.value.trim() ?? '')}
    >
      <FormField
        layout='vertical'
        label={t('label')}
        error={failure?.message}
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
    </DialogForm>
  )
}

/** Where a guest answers Remote Desktop, for an administrator. */
export const RdpAddressDialog = ({ open, onOpenChange, ...form }: RdpAddressDialogProps) => {
  const t = useTranslations('virtualMachines.console.remote.address')
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('title')}
      description={t('description')}
    >
      <AddressForm
        {...form}
        close={() => onOpenChange(false)}
      />
    </FormDialog>
  )
}
