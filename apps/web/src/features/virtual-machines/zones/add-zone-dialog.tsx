'use client'

import { useState } from 'react'
import { zoneLimits } from '@rebroid/core/contracts/zone-values'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { useAction } from '@/hooks/use-action'
import { createZoneAction } from '@/server/orchestrator/zones/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { useZonesRefresh } from './use-zone-actions'

/** Asks for a name only. The page of the new zone is where its agents and people are chosen. */
export const AddZoneDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const t = useTranslations('zones')
  const router = useRouter()
  const refresh = useZonesRefresh()
  const { run, pending, failure, clearFailure } = useAction()
  const [name, setName] = useState('')
  const add = () =>
    run(async () => {
      const zone = unwrapActionResult(await createZoneAction({ name: name.trim() }))
      refresh()
      router.push(pagePath('/admin/hosts/zones/[zoneId]', { zoneId: zone.id }))
    })
  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!pending) onOpenChange(next)
      }}
      onOpenChangeComplete={next => {
        if (next) return
        setName('')
        clearFailure()
      }}
    >
      <DialogContent>
        <form
          className='grid min-w-0 gap-4'
          onSubmit={event => {
            event.preventDefault()
            if (name.trim()) void add()
          }}
        >
          <DialogHeader>
            <DialogTitle className='pe-8'>{t('add.title')}</DialogTitle>
            <DialogDescription>{t('add.description')}</DialogDescription>
          </DialogHeader>
          <FormField
            layout='vertical'
            label={t('fields.name')}
            required
            error={failure?.message}
          >
            <Input
              name='name'
              required
              maxLength={zoneLimits.name}
              autoComplete='off'
              disabled={pending}
              value={name}
              onChange={event => {
                clearFailure()
                setName(event.target.value)
              }}
            />
          </FormField>
          <DialogActions
            onCancel={() => onOpenChange(false)}
            cancelDisabled={pending}
            disabled={name.trim() === ''}
            pending={pending}
            pendingLabel={t('add.pending')}
            submitLabel={t('add.action')}
          />
        </form>
      </DialogContent>
    </Dialog>
  )
}
