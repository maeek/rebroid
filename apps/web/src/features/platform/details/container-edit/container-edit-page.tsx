'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { useFailureText } from '@/hooks/use-failure-text'
import { useFocusOnProblem } from '@/hooks/use-focus-on-problem'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { useMarkIdentity } from '@/shared/ui/document-identity'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useContainerUpdates } from '../../hooks/use-container-updates'
import { draftOf, draftProblems, type ContainerDraft } from './container-draft'
import { ContainerJobNotice } from './container-job-notice'
import { LimitsSection } from './limits-section'
import { MountsSection } from './mounts-section'
import { PortsSection } from './ports-section'
import { ReviewDialog } from './review-dialog'
import { useChangeItems } from './use-change-items'
import { VariablesSection } from './variables-section'
import type { DockerResourceRef } from '@/shared/contracts/platform'
import type { ContainerSettings, ContainerSettingValues } from '@rebroid/core/contracts/docker'

/** What came of the last try, when the container is as it was before. */
interface Outcome {
  phase: 'restored' | 'failed'
  message: string | null
}

/** Follows the replacement of the container and leads to the new one. What did not work is told on this page. */
const useReplacement = (container: DockerResourceRef) => {
  const router = useRouter()
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  /** The new container is there, and this page only waits for its own to open. */
  const [replaced, setReplaced] = useState(false)
  const isThis = ({ hostId, id }: DockerResourceRef) => hostId === container.hostId && id === container.id
  const { running, followEdit } = useContainerUpdates((target, update) => {
    if (!isThis(target)) return undefined
    if (update?.phase === 'updated') {
      setReplaced(true)
      router.replace(containerResourceHref({ hostId: container.hostId, id: update.containerId }))
      return undefined
    }
    if (update?.phase !== 'restored' && update?.phase !== 'failed') return undefined
    setOutcome({ phase: update.phase, message: update.message })
    return 'shown'
  })
  return {
    job: running.find(({ target }) => isThis(target)),
    replaced,
    outcome,
    clearOutcome: () => setOutcome(null),
    follow: (name: string, jobId: string) => {
      setOutcome(null)
      followEdit({ ...container, name }, jobId)
    }
  }
}

const EditForm = ({
  container,
  values: given,
  replacement
}: {
  container: DockerResourceRef
  values: ContainerSettingValues
  replacement: ReturnType<typeof useReplacement>
}) => {
  const t = useTranslations('platformContainerEdit')
  // The form goes on from what it opened with, also when the page is read again.
  const [values] = useState(given)
  const [draft, setDraft] = useState<ContainerDraft>(() => draftOf(values))
  const [submitted, setSubmitted] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const { root, focusProblem } = useFocusOnProblem()
  const lastId = useRef(0)
  const changeCount = useChangeItems()(draft, values).length
  const { job, replaced, clearOutcome, follow } = replacement
  const busy = job !== undefined || replaced

  const found = draftProblems(draft, values)
  const problems = submitted
    ? found
    : Object.fromEntries(Object.entries(found).filter(([, problem]) => problem !== 'missing'))
  const form = {
    values,
    draft,
    problems,
    update: (patch: Partial<ContainerDraft>) => {
      setDraft(current => ({ ...current, ...patch }))
      clearOutcome()
    },
    nextId: () => {
      lastId.current += 1
      return `new:${lastId.current}`
    }
  }

  const review = () => {
    setSubmitted(true)
    if (Object.keys(found).length > 0) focusProblem()
    else setReviewing(true)
  }

  return (
    <div
      ref={root}
      className='min-w-0'
    >
      <fieldset
        role='presentation'
        disabled={busy}
        // Also what is not a form control, such as a list to choose from.
        inert={busy}
        className='min-w-0 transition-opacity duration-150 ease-out disabled:opacity-60'
      >
        <SettingsSections>
          <VariablesSection form={form} />
          <PortsSection form={form} />
          <MountsSection form={form} />
          <LimitsSection form={form} />
        </SettingsSections>
      </fieldset>
      <UnsavedChanges
        saveLabel={t('review')}
        changeCount={busy ? 0 : changeCount}
        onSave={review}
        onDiscard={() => {
          setDraft(draftOf(values))
          setSubmitted(false)
          clearOutcome()
        }}
      />
      <ReviewDialog
        open={reviewing}
        container={container}
        values={values}
        draft={draft}
        onClose={() => setReviewing(false)}
        onStarted={jobId => {
          setReviewing(false)
          follow(values.name, jobId)
        }}
      />
    </div>
  )
}

const EditLayout = ({ resource, children }: { resource?: ReactNode; children: ReactNode }) => (
  <StandardPage>
    <PageHeader
      page='/admin/docker/containers/[hostId]/[id]/edit'
      resource={resource}
    />
    <PageContent>{children}</PageContent>
  </StandardPage>
)

/** Changes the settings of a container, which its host then replaces by one that has them. */
export const ContainerEditPage = ({
  container,
  name,
  settings
}: {
  container: DockerResourceRef
  /** With the name of its host when there is more than one. */
  name: string
  settings: ContainerSettings
}) => {
  const t = useTranslations('platformContainerEdit')
  const replacement = useReplacement(container)
  const { job, outcome } = replacement
  useMarkIdentity('docker')
  const { editRefusal, values } = settings
  // Changes are applied from the bottom of a long page, and what comes of them is said at its top.
  const status = useRef<HTMLDivElement>(null)
  const statusKey = job?.jobId ?? outcome?.phase
  useEffect(() => {
    if (statusKey) status.current?.scrollIntoView({ block: 'center' })
  }, [statusKey])
  const editable = values !== null && (editRefusal === null || job !== undefined || outcome !== null)
  return (
    <EditLayout resource={name}>
      <div
        ref={status}
        aria-live='polite'
        className='empty:hidden'
      >
        {job ? <ContainerJobNotice job={job} /> : null}
        {!job && outcome ? (
          <Notice
            tone='danger'
            title={t(outcome.phase === 'restored' ? 'restored' : 'saveRefused')}
            description={outcome.message ?? undefined}
          />
        ) : null}
        {!job && !outcome && editRefusal !== null ? (
          <Notice
            tone='warning'
            title={t('refused')}
            description={editRefusal}
          />
        ) : null}
      </div>
      {editable ? (
        <EditForm
          container={container}
          values={values}
          replacement={replacement}
        />
      ) : null}
    </EditLayout>
  )
}

/** The host did not say what the container has, such as one whose agent is too old for it. */
export const ContainerEditUnavailable = ({ failure }: { failure: ActionError }) => {
  const t = useTranslations('platformContainerEdit')
  const failureText = useFailureText()
  const { isRefreshing, refresh } = useRouterRefresh()
  return (
    <EditLayout>
      <Notice
        tone='danger'
        title={t('loadFailed')}
        description={failureText.message(new ActionResultError(failure))}
        retry={{ onRetry: refresh, pending: isRefreshing, variant: 'outline' }}
      />
    </EditLayout>
  )
}

/** The page while the settings are read: the sections are known, what is in them is not. */
export const ContainerEditLoading = () => {
  const t = useTranslations('platformContainerEdit')
  const rows = { variables: 4, ports: 2, mounts: 2, limits: 3 } as const
  return (
    <EditLayout resource={<Skeleton className='h-3.5 w-24' />}>
      <SettingsSections>
        {(['variables', 'ports', 'mounts', 'limits'] as const).map(section => (
          <SettingsSection
            key={section}
            title={t(`${section}.title`)}
          >
            <div
              aria-hidden
              className='grid gap-2 px-6 py-4 max-sm:px-4'
            >
              {Array.from({ length: rows[section] }, (_, index) => (
                <Skeleton
                  key={index}
                  className='h-9 w-full'
                />
              ))}
            </div>
          </SettingsSection>
        ))}
      </SettingsSections>
    </EditLayout>
  )
}
