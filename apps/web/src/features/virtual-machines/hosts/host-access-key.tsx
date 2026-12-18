'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useFailureText } from '@/hooks/use-failure-text'
import { getBff } from '@/lib/http/bff'
import { authorizedKeysCommand, authorizedKeyWithFrom, hostPublicKeyQueryKey, parseFromList } from './host-model'
import type { VirtualMachineHostPublicKey } from '@/shared/contracts/virtual-machines'

const fromDelayMs = 400

const useDebounced = (value: string, delayMs: number) => {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs)
    return () => clearTimeout(timer)
  }, [value, delayMs])
  return debounced
}

const CopyBlock = ({
  label,
  description,
  value,
  rows,
  children
}: {
  label: string
  description?: string
  value: string
  rows?: number
  children?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.hosts.accessKey')
  return (
    <div className='grid min-w-0 gap-2'>
      <div className='flex min-w-0 items-end justify-between gap-3'>
        <div className='grid min-w-0 gap-0.5'>
          <p className='text-sm font-medium'>{label}</p>
          {description ? <p className='text-xs text-foreground-muted'>{description}</p> : null}
        </div>
        <CopyButton
          value={value}
          label={t('copy', { what: label })}
          variant='ghost'
          size='sm'
          iconOnly
        />
      </div>
      {children}
      <Textarea
        readOnly
        aria-label={label}
        rows={rows ?? Math.min(value.split('\n').length + 1, 8)}
        spellCheck={false}
        wrap='soft'
        className='min-h-0 font-mono text-xs leading-5'
        value={value}
        onFocus={event => event.currentTarget.select()}
      />
    </div>
  )
}

const securingParts = ['restrict', 'command', 'from', 'pin', 'sshd', 'rekey'] as const

/** What each part of the connection does, as facts. */
const SecuringGuidance = ({ username }: { username: string }) => {
  const t = useTranslations('virtualMachines.hosts.accessKey.securing')
  return (
    <Disclosure className='grid gap-4'>
      <DisclosureSummary className='flex items-center gap-2 text-sm font-medium'>
        <DisclosureChevron direction='right' />
        {t('title')}
      </DisclosureSummary>
      <div className='grid min-w-0 gap-3 pt-4'>
        <p className='text-xs text-foreground-muted'>{t('intro')}</p>
        <dl className='grid gap-3'>
          {securingParts.map(part => (
            <div
              key={part}
              className='grid gap-0.5'
            >
              <dt className='text-sm font-medium'>{t(`${part}.title`)}</dt>
              <dd className='text-xs leading-relaxed text-foreground-muted'>{t(`${part}.body`, { user: username })}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Disclosure>
  )
}

/**
 * What an admin puts on the host: one command for the SSH user that adds the `authorized_keys` line, the line itself
 * with an optional `from=` list, and an optional `sshd_config` block. `seed` is the key already in hand, such as the
 * one a new host came with. `fixed` is a key Rebroid just generated and will not return again: it is held here, the
 * `from=` list is applied to it in the browser and nothing is read from the server.
 */
export const HostAccessKey = ({
  hostId,
  username,
  seed,
  fixed,
  className
}: {
  hostId: string
  username: string
  seed?: VirtualMachineHostPublicKey
  fixed?: VirtualMachineHostPublicKey
  className?: string
}) => {
  const t = useTranslations('virtualMachines.hosts.accessKey')
  const failureText = useFailureText()
  const [from, setFrom] = useState('')
  const applied = useDebounced(from.trim(), fromDelayMs)
  const key = useQuery({
    queryKey: hostPublicKeyQueryKey(hostId, applied),
    queryFn: ({ signal }) =>
      getBff<VirtualMachineHostPublicKey>(
        `/api/bff/virtual-machines/hosts/${encodeURIComponent(hostId)}/public-key${
          applied ? `?${new URLSearchParams({ from: applied })}` : ''
        }`,
        signal
      ),
    ...(fixed ? { enabled: false } : {}),
    ...(applied === '' && seed ? { initialData: seed } : {}),
    placeholderData: previous => previous,
    staleTime: 10_000
  })

  if (key.isError && !key.data)
    return (
      <Notice
        tone='danger'
        title={t('loadFailed')}
        description={failureText.message(key.error)}
      />
    )
  const parsedFrom = parseFromList(from)
  const data =
    fixed && !parsedFrom.invalid
      ? { ...fixed, authorizedKey: authorizedKeyWithFrom(fixed.authorizedKey, parsedFrom.addresses) }
      : (fixed ?? key.data)
  return (
    <div className={className ?? 'grid min-w-0 gap-5'}>
      <p className='text-sm leading-relaxed'>{t('intro', { user: username })}</p>
      {data?.pending ? (
        <Notice
          tone='info'
          title={t('pendingTitle')}
          description={t('pending')}
        />
      ) : null}
      {data ? (
        <>
          <FormField
            layout='vertical'
            label={t('from')}
            description={t('fromDescription')}
            error={fixed && parsedFrom.invalid ? t('fromInvalid') : undefined}
          >
            <Input
              name='from'
              autoComplete='off'
              spellCheck={false}
              inputMode='text'
              value={from}
              onChange={event => setFrom(event.target.value)}
            />
          </FormField>
          <CopyBlock
            label={t('command', { user: username })}
            description={t('commandDescription')}
            value={authorizedKeysCommand(data.authorizedKey)}
            rows={5}
          />
          <Disclosure className='grid gap-4'>
            <DisclosureSummary className='flex items-center gap-2 text-sm font-medium'>
              <DisclosureChevron direction='right' />
              {t('manual')}
            </DisclosureSummary>
            <div className='grid min-w-0 gap-5 pt-4'>
              <CopyBlock
                label={t('authorizedKey')}
                description={t('authorizedKeyDescription', { user: username })}
                value={data.authorizedKey}
              />
              <CopyBlock
                label={t('publicKey')}
                description={t('publicKeyDescription')}
                value={data.publicKey}
              />
            </div>
          </Disclosure>
          <Disclosure className='grid gap-4'>
            <DisclosureSummary className='flex items-center gap-2 text-sm font-medium'>
              <DisclosureChevron direction='right' />
              {t('restrict')}
            </DisclosureSummary>
            <div className='grid min-w-0 gap-5 pt-4'>
              <CopyBlock
                label={t('sshd')}
                description={t('sshdDescription', { user: username })}
                value={data.suggestedSshdConfig}
              />
            </div>
          </Disclosure>
          <SecuringGuidance username={username} />
        </>
      ) : (
        <Skeleton className='h-40 w-full' />
      )}
    </div>
  )
}
