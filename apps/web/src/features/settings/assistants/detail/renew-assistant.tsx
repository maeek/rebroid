import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { useAction } from '@/hooks/use-action'
import { renewAssistantAction } from '@/server/users/actions/assistant-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { AssistantSetup } from '../connect/assistant-setup'
import { defaultExpiryDays, ExpiryField } from '../connect/expiry-field'
import type { AssistantSummary } from '@/shared/contracts/assistant'

const RenewForm = ({
  id,
  maxExpiryDays,
  onRenewed
}: {
  id: string
  maxExpiryDays: number
  onRenewed: (assistant: AssistantSummary, token: string) => void
}) => {
  const t = useTranslations('settingsAssistants.renew')
  const [expiryDays, setExpiryDays] = useState(() => defaultExpiryDays(maxExpiryDays))
  const { run, pending, failure } = useAction()
  return (
    <DialogForm
      submitLabel={t('submit')}
      pendingLabel={t('pending')}
      pending={pending}
      failure={failure}
      onSubmit={() =>
        void run(async () => {
          const { assistant, credential } = unwrapActionResult(await renewAssistantAction(id, expiryDays))
          onRenewed(assistant, credential)
        })
      }
    >
      <ExpiryField
        maxDays={maxExpiryDays}
        value={expiryDays}
        onChange={setExpiryDays}
      />
    </DialogForm>
  )
}

/** Gives the assistant a new token, for one that expired or leaked. What it may do stays. */
export const RenewAssistant = ({
  assistant,
  maxExpiryDays,
  onRenewed
}: {
  assistant: AssistantSummary
  maxExpiryDays: number
  onRenewed: (assistant: AssistantSummary) => void
}) => {
  const t = useTranslations('settingsAssistants.renew')
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [token, setToken] = useState('')
  return (
    <>
      <Button
        ref={trigger}
        type='button'
        variant='secondary'
        aria-haspopup='dialog'
        onClick={() => {
          // The dialog may still be closing, with the last token in it.
          setToken('')
          setOpen(true)
        }}
      >
        {t('trigger')}
      </Button>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        onClosed={() => setToken('')}
        title={token ? t('readyTitle') : t('title')}
        description={token ? undefined : t('description')}
        size={token ? '2xl' : 'md'}
        finalFocus={trigger}
      >
        {token ? (
          <>
            <AssistantSetup
              tool={assistant.tool}
              token={token}
              renews
            />
            <DialogFooter>
              <Button
                type='button'
                onClick={() => setOpen(false)}
              >
                {t('done')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <RenewForm
            id={assistant.id}
            maxExpiryDays={maxExpiryDays}
            onRenewed={(renewed, next) => {
              setToken(next)
              onRenewed(renewed)
            }}
          />
        )}
      </FormDialog>
    </>
  )
}
