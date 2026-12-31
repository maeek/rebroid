'use client'

import { useState } from 'react'
import { containerNamePattern } from '@rebroid/core/contracts/docker-values'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import {
  copyPlatformContainerAction,
  readPlatformContainerSettingsAction
} from '@/server/orchestrator/platform/container-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { portDraftOf, portInputs, portProblems, type PortDraft } from './container-draft'
import { patchRow } from './container-form'
import { MovedImageQuestion } from './moved-image-question'
import { useProblemText } from './use-setting-names'
import type { DockerResourceRef } from '@/shared/contracts/platform'
import type { ContainerCopy, ContainerSettingValues } from '@rebroid/core/contracts/docker'

export type DuplicateTarget = DockerResourceRef & { name: string }

interface CreatedCopy extends DockerResourceRef {
  name: string
  leftOut: ContainerCopy['leftOut']
}

const refOf = ({ hostId, id }: DuplicateTarget): DockerResourceRef => ({ hostId, id })

const longestName = 128
const copyName = (name: string) => `${name.slice(0, longestName - '-copy'.length)}-copy`

/** Data that both containers would write to: volumes with a name and folders of the host. */
const sharedData = ({ mounts, mountsRefusal }: ContainerSettingValues) =>
  mountsRefusal === null ? mounts.filter(({ source, readOnly }) => source !== null && !readOnly) : []

/** The ports of the copy, each on a free port of the host until somebody chooses one. */
const copyPorts = ({ ports, portsRefusal }: ContainerSettingValues) =>
  portsRefusal === null ? ports.map(portDraftOf).map(port => ({ ...port, hostPort: '' })) : []

const HostPorts = ({ ports, onChange }: { ports: readonly PortDraft[]; onChange: (ports: PortDraft[]) => void }) => {
  const t = useTranslations('platformContainerEdit')
  const problemText = useProblemText()
  const problems = portProblems(ports)
  return (
    <section
      aria-label={t('copy.ports')}
      className='grid gap-3'
    >
      <div className='grid gap-1'>
        <h3 className='text-sm font-medium'>{t('copy.ports')}</h3>
        <p className='text-xs text-foreground-muted touch:text-sm/5'>{t('copy.portsHint')}</p>
      </div>
      <ul className='grid gap-2'>
        {ports.map(port => {
          const problem = problems[`${port.id}.hostPort`]
          const name = `${port.containerPort}/${port.protocol}`
          return (
            <li
              key={port.id}
              className='grid grid-cols-[minmax(0,1fr)_9rem] items-start gap-x-3'
            >
              <span className='flex min-h-9 items-center gap-2 font-mono text-sm [overflow-wrap:anywhere] touch:min-h-(--touch-target-size)'>
                {name}
                {port.hostIp ? <span className='text-xs text-foreground-muted'>{port.hostIp}</span> : null}
              </span>
              <div className='grid gap-1'>
                <Input
                  className='font-mono placeholder:font-sans'
                  aria-label={t('copy.portOf', { port: name })}
                  aria-invalid={problem ? true : undefined}
                  autoComplete='off'
                  inputMode='numeric'
                  maxLength={5}
                  placeholder={t('ports.freePort')}
                  value={port.hostPort}
                  onChange={event => onChange(patchRow(ports, port.id, { hostPort: event.target.value }))}
                />
                {problem ? <span className='text-xs text-danger'>{problemText(problem)}</span> : null}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

const SharedDataNotice = ({ values }: { values: ContainerSettingValues }) => {
  const t = useTranslations('platformContainerEdit.copy')
  const shared = sharedData(values)
  if (shared.length === 0) return null
  return (
    <Notice
      tone='warning'
      title={t('shared')}
      description={t('sharedHint')}
    >
      <ul className='mt-1 grid gap-0.5 font-mono text-xs/5'>
        {shared.map(({ source, target }) => (
          <li
            key={target}
            className='[overflow-wrap:anywhere]'
          >
            {source}
          </li>
        ))}
      </ul>
    </Notice>
  )
}

const DuplicateForm = ({ target, onCreated }: { target: DuplicateTarget; onCreated: (copy: CreatedCopy) => void }) => {
  const t = useTranslations('platformContainerEdit')
  const tRename = useTranslations('platformDetails.container.rename')
  const failureText = useFailureText()
  const { run, pending, failure } = useAction()
  const settings = useQuery({
    queryKey: ['platform', 'container-settings', target.hostId, target.id],
    queryFn: async () => unwrapActionResult(await readPlatformContainerSettingsAction(refOf(target))),
    staleTime: 0,
    // The values of variables are in it, so it is not kept.
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false
  })
  const [name, setName] = useState(() => copyName(target.name))
  const [start, setStart] = useState(true)
  const [chosenPorts, setChosenPorts] = useState<PortDraft[] | null>(null)
  const [accepted, setAccepted] = useState(false)

  const values = settings.data?.values ?? null
  const refusal = settings.data?.copyRefusal ?? null
  const ports = chosenPorts ?? (values ? copyPorts(values) : [])
  const hasMoved = values?.image.hasMoved ?? false
  const wanted = name.trim()
  const validName = containerNamePattern.test(wanted)

  const duplicate = () =>
    run(async () => {
      const { id, leftOut } = unwrapActionResult(
        await copyPlatformContainerAction({
          ...refOf(target),
          name: wanted,
          start,
          changes: ports.length > 0 ? { ports: portInputs(ports) } : {},
          acceptNewImage: hasMoved && accepted
        })
      )
      onCreated({ hostId: target.hostId, id, name: wanted, leftOut })
    })

  if (refusal !== null)
    return (
      <Notice
        tone='warning'
        title={t('copy.refused')}
        description={refusal}
      />
    )
  if (settings.error)
    return (
      <Notice
        tone='danger'
        title={t('loadFailed')}
        description={failureText.message(settings.error)}
        retry={{ onRetry: () => void settings.refetch(), pending: settings.isFetching, variant: 'outline' }}
      />
    )
  return (
    <DialogForm
      submitLabel={t('copy.submit')}
      pendingLabel={t('copy.pending')}
      pending={pending}
      submitDisabled={!values || !validName || Object.keys(portProblems(ports)).length > 0 || (hasMoved && !accepted)}
      failure={failure}
      failureTitle={t('copy.failed')}
      onSubmit={() => void duplicate()}
    >
      <FormField
        layout='vertical'
        label={t('copy.name')}
        error={wanted && !validName ? tRename('invalid') : undefined}
      >
        <Input
          autoComplete='off'
          autoCapitalize='off'
          spellCheck={false}
          maxLength={longestName}
          value={name}
          onChange={event => setName(event.target.value)}
        />
      </FormField>
      <FormField
        layout='horizontal'
        label={t('copy.start')}
        description={
          start && values && values.keptPorts.length > 0
            ? t('copy.keptPorts', { ports: values.keptPorts.join(', ') })
            : undefined
        }
      >
        <Switch
          checked={start}
          onCheckedChange={setStart}
        />
      </FormField>
      {values ? null : <Skeleton className='h-16 w-full rounded-control' />}
      {ports.length > 0 ? (
        <HostPorts
          ports={ports}
          onChange={setChosenPorts}
        />
      ) : null}
      {values ? <SharedDataNotice values={values} /> : null}
      {values && hasMoved ? (
        <MovedImageQuestion
          image={values.image.reference}
          accepted={accepted}
          onAcceptedChange={setAccepted}
        />
      ) : null}
    </DialogForm>
  )
}

const omissionKinds = ['network', 'address', 'mac-address', 'alias', 'hostname', 'volume', 'compose-project'] as const

/** What the copy did not get, and the way to it. */
const CreatedCopyBody = ({ copy, onClose }: { copy: CreatedCopy; onClose: () => void }) => {
  const t = useTranslations('platformContainerEdit.copy')
  const omission = ({ kind, value, network }: ContainerCopy['leftOut'][number]) => {
    const known = omissionKinds.find(name => name === kind) ?? 'other'
    return t(`omissions.${known}`, { value, network: network ?? '' })
  }
  return (
    <div className='grid min-w-0 gap-4'>
      {copy.leftOut.length > 0 ? (
        <section className='grid gap-2 text-sm'>
          <h3 className='font-medium'>{t('leftOut')}</h3>
          <ul className='grid gap-1.5 text-foreground-muted'>
            {copy.leftOut.map((item, index) => (
              <li
                key={index}
                className='[overflow-wrap:anywhere]'
              >
                {omission(item)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <div className='flex flex-wrap justify-end gap-2'>
        <Button
          type='button'
          variant='secondary'
          onClick={onClose}
        >
          {t('close')}
        </Button>
        <Button asChild>
          <Link href={containerResourceHref(copy)}>{t('open')}</Link>
        </Button>
      </div>
    </div>
  )
}

/** Makes a second container with the settings of one, from its page and from the lists. */
export const DuplicateContainerDialog = ({
  target,
  onClose,
  onCreated
}: {
  target: DuplicateTarget | null
  onClose: () => void
  /** The copy is there. The dialog stays open and says what it did not get. */
  onCreated: () => void
}) => {
  const t = useTranslations('platformContainerEdit.copy')
  // The form stays while the dialog closes.
  const [shown, setShown] = useState(target)
  const [copy, setCopy] = useState<CreatedCopy | null>(null)
  if (target && target !== shown) {
    setShown(target)
    setCopy(null)
  }
  return (
    <FormDialog
      open={target !== null}
      size='lg'
      title={copy ? t('created', { name: copy.name }) : t('title', { name: shown?.name ?? '' })}
      description={copy ? t('createdHint', { original: shown?.name ?? '' }) : undefined}
      onOpenChange={open => {
        if (!open) onClose()
      }}
    >
      {shown && !copy ? (
        <DuplicateForm
          key={`${shown.hostId}/${shown.id}`}
          target={shown}
          onCreated={created => {
            setCopy(created)
            onCreated()
          }}
        />
      ) : null}
      {copy ? (
        <CreatedCopyBody
          copy={copy}
          onClose={onClose}
        />
      ) : null}
    </FormDialog>
  )
}
