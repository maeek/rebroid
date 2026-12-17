'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { CopyButton } from '@/components/ui/copy-button'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import {
  securityAuditResultKey,
  securityAuditSettingsChecks,
  securityAuditSettingsHref,
  securityAuditSnippets,
  securityAuditStatusTone
} from '../model/security-audit-presentation'
import type { SecurityAuditCheck } from '@/shared/contracts/security-audit'

const Snippet = ({ label, text }: { label: string; text: string }) => (
  <div className='grid min-w-0 gap-1.5'>
    <div className='flex min-w-0 items-center justify-between gap-2'>
      <span className='text-xs font-medium text-foreground-muted'>{label}</span>
      <CopyButton
        value={text}
        size='sm'
        variant='ghost'
      />
    </div>
    <pre className='m-0 overflow-x-auto rounded-control bg-surface-band px-3 py-2 font-mono text-xs leading-6 whitespace-pre'>
      <code>{text}</code>
    </pre>
  </div>
)

export const SecurityAuditCheckRow = ({ check }: { check: SecurityAuditCheck }) => {
  const t = useTranslations('platformSecurityAudit')
  const result = asDynamicTranslator(t)
  const snippet = check.status === 'in_place' ? undefined : securityAuditSnippets[check.id]
  const showChange = check.status === 'attention' || check.status === 'review'
  return (
    <li className='grid min-w-0 gap-2 py-4 first:pt-1 last:pb-1'>
      <div className='flex min-w-0 flex-wrap items-start justify-between gap-2'>
        <h3 className='min-w-0 text-sm font-medium wrap-anywhere'>{t(`checks.${check.id}.title`)}</h3>
        <Badge variant={securityAuditStatusTone[check.status]}>{t(`status.${check.status}`)}</Badge>
      </div>
      <p className='text-sm text-foreground-muted'>{result(securityAuditResultKey(check))}</p>
      {check.observed ? (
        <p className='min-w-0 text-xs text-foreground-muted wrap-anywhere'>
          {t('observed')} <code className='font-mono text-foreground'>{check.observed}</code>
        </p>
      ) : null}
      {showChange ? <p className='text-sm'>{t(`checks.${check.id}.change`)}</p> : null}
      {showChange && securityAuditSettingsChecks.has(check.id) ? (
        <Link
          className='w-fit text-sm text-primary underline-offset-2 hover:underline'
          href={securityAuditSettingsHref}
        >
          {t('settingsLink')}
        </Link>
      ) : null}
      {snippet ? (
        <Snippet
          label={t(`snippet.${snippet.kind}`)}
          text={snippet.text}
        />
      ) : null}
    </li>
  )
}
