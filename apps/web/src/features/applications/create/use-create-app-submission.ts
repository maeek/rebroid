import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useTopLoader } from 'nextjs-toploader'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { sendBff } from '@/lib/http/bff'
import { submitCreateApplicationAction } from '@/server/orchestrator/applications/actions/configuration/create-update-actions'
import { isActionResult } from '@/shared/actions/action-result'
import { unconfirmedAppCreationMessage, type CreateApplicationActionInput } from '@/shared/contracts/application'
import { isApplicationId } from '@/shared/model/application-id'
import { pagePath } from '@/shared/navigation/path'

export type CreateAppFailure = {
  message: string
  requestId?: string
  hasFieldErrors?: boolean
  focusName?: boolean
}

/** Creates the device, opens its page and saves its icon behind it. Keeps why it failed until the next try. */
export const useCreateAppSubmission = () => {
  const t = useTranslations('applications.create.form')
  const failureText = useFailureText()
  const topLoader = useTopLoader()
  const router = useRouter()
  const [phase, setPhase] = useState<'idle' | 'creating' | 'opening'>('idle')
  const [failure, setFailure] = useState<CreateAppFailure | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({})
  const submitting = useRef(false)

  const fail = (reason: CreateAppFailure) => {
    topLoader.done(true)
    setFailure(reason)
  }

  const saveIcon = async (id: string, icon: string, destination: string) => {
    try {
      const savedIcon = await sendBff<string | null>(`/api/bff/devices/${id}/icon`, { icon }, 'PATCH')
      if (!savedIcon) return
      if (window.location.pathname === destination) router.refresh()
      toast({ title: t('iconSaved'), variant: 'success' })
    } catch (error) {
      toast({
        title: t('iconSaveFailed'),
        ...failureText.toastFields(error, t('iconSaveFailedHint')),
        variant: 'danger'
      })
    }
  }

  const create = async (input: CreateApplicationActionInput, icon: string | null) => {
    setFailure(null)
    setFieldErrors({})
    submitting.current = true
    setPhase('creating')
    topLoader.start()
    topLoader.setProgress(0.1)
    try {
      const result = await submitCreateApplicationAction(input)
      if (!isActionResult(result)) throw new Error('Invalid create-app action result')
      if (!result.ok) {
        const errors = result.error.fieldErrors ?? {}
        fail({ ...result.error, hasFieldErrors: Object.keys(errors).length > 0, focusName: Boolean(errors.name) })
        setFieldErrors(errors)
        return
      }
      const id = result.data?.id
      if (!isApplicationId(id)) {
        fail({ message: unconfirmedAppCreationMessage, requestId: result.requestId })
        return
      }
      const destination = pagePath('/machines/android/[slug]', { slug: id })
      setPhase('opening')
      topLoader.setProgress(1)
      toast({
        title: t('created'),
        description: icon ? t('createdIconSaving') : t('createdTrack'),
        variant: 'success'
      })
      router.push(destination)
      if (icon) void saveIcon(id, icon, destination)
    } catch {
      fail({ message: unconfirmedAppCreationMessage })
    } finally {
      submitting.current = false
      setPhase(current => (current === 'opening' ? current : 'idle'))
    }
  }

  return {
    phase,
    creating: phase !== 'idle',
    failure,
    fieldErrors,
    /** Drops what the server said about fields that have changed since. */
    clearFieldErrors: (...fields: string[]) =>
      setFieldErrors(current =>
        Object.fromEntries(Object.entries(current).filter(([field]) => !fields.includes(field)))
      ),
    /** Shows the problems of a draft that is not sent. */
    refuse: (errors: Record<string, string[]>, message: string) => {
      setFieldErrors(errors)
      setFailure({ message, hasFieldErrors: true })
    },
    /** Whether a create is under way, also before the page has rendered again. */
    isSubmitting: () => submitting.current,
    create
  }
}
