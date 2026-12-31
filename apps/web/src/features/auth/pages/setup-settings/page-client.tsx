'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Skeleton } from '@/components/ui/skeleton'
import { AuthHeading } from '@/features/auth/components/auth-panel'
import { SetupStepActions, SetupStepper } from '@/features/auth/components/setup-steps'
import { useSetupDraft } from '@/features/auth/first-setup/setup-draft'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { finishSetupAction } from '@/server/setup/finish-setup-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { usageSetupPath } from '@/shared/model/auth-return-path'
import { pagePath } from '@/shared/navigation/path'
import { SettingsSections } from '@/shared/ui/settings/settings-layout'
import { AndroidSetupSection } from './android-section'
import { ChecksSetupSection } from './checks-section'
import { ContainersSetupSection } from './containers-section'
import { finishRequest, initialSettingsDraft, type SetupSettingsDraft } from './settings-draft'
import { TimeZoneSetupSection } from './time-zone-section'
import type { SetupSettingsFacts } from '@/shared/contracts/first-setup'

type SetupSettingsPageProps = { loading: true } | { loading?: false; facts: SetupSettingsFacts }

const LoadingSections = () => (
  <SettingsSections>
    <Skeleton className='h-80 w-full rounded-panel' />
    <Skeleton className='h-44 w-full rounded-panel' />
  </SettingsSections>
)

/** The last step of the first setup: the settings of what was chosen. **Finish setup** saves the choice and them. */
export const SetupSettingsPageClient = (props: SetupSettingsPageProps) => {
  const t = useTranslations('auth.setupSettings')
  const tSteps = useTranslations('auth.setupSteps')
  const failureText = useFailureText()
  const router = useRouter()
  const { draft: kept, update } = useSetupDraft()
  const [pending, setPending] = useState(false)
  const facts = props.loading ? null : props.facts
  const selection = kept.selection?.selected
  const chosen = Boolean(selection?.length)
  const draft = facts && (kept.settings ?? initialSettingsDraft(facts))

  // A reload forgets the choice, and this page alone cannot say what to turn on.
  useEffect(() => {
    if (!props.loading && !chosen) router.replace(usageSetupPath)
  }, [props.loading, chosen, router])

  const change = (part: Partial<SetupSettingsDraft>) => {
    if (draft) update({ settings: { ...draft, ...part } })
  }

  const finish = async () => {
    if (!facts || !draft || !selection || pending) return
    setPending(true)
    try {
      const { failed } = unwrapActionResult(await finishSetupAction(finishRequest(draft, selection, facts)))
      if (failed.length)
        toast({
          title: t('unfinished.title'),
          description: failed.map(part => t(`unfinished.${part}`)).join(' '),
          variant: 'warning'
        })
      router.replace(pagePath('/machines'))
      router.refresh()
    } catch (error) {
      failureText.toast(t('errorTitle'), error)
      setPending(false)
    }
  }

  return (
    <div className='@container/setup grid min-w-0 gap-6 sm:gap-8'>
      <SetupStepper current='settings' />
      <AuthHeading
        title={t('title')}
        description={t('description')}
      />
      {facts && draft && selection ? (
        <SettingsSections>
          {selection.includes('android') ? (
            <AndroidSetupSection
              facts={facts.android}
              draft={draft}
              disabled={pending}
              onChange={change}
            />
          ) : null}
          {selection.includes('container-workspaces') ? (
            <ContainersSetupSection
              images={draft.images}
              disabled={pending}
              onChange={images => change({ images })}
            />
          ) : null}
          <ChecksSetupSection
            draft={draft}
            withImages={selection.includes('docker')}
            disabled={pending}
            onChange={change}
          />
          <TimeZoneSetupSection server={facts.timeZone} />
        </SettingsSections>
      ) : (
        <LoadingSections />
      )}
      <SetupStepActions disabled={pending}>
        <MutationButton
          type='button'
          size='lg'
          variant={chosen && facts ? 'primary' : 'secondary'}
          className='@lg/setup:min-w-40'
          disabled={!facts || !chosen || pending}
          pending={pending}
          pendingLabel={t('finishPending')}
          onClick={() => void finish()}
        >
          {t('finish')}
        </MutationButton>
        <Button
          asChild
          size='lg'
          variant='outline'
        >
          <Link href={usageSetupPath}>{tSteps('back')}</Link>
        </Button>
      </SetupStepActions>
    </div>
  )
}
