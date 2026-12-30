'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { cn } from '@/lib/utils'
import { securityAuditStatusFill } from '@/shared/ui/platform/security-audit-bar'
import { SettingsBlock } from '@/shared/ui/settings/settings-layout'
import {
  securityAuditResultKey,
  securityAuditSettingsLinks,
  securityAuditSnippets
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
  const settingsLink = securityAuditSettingsLinks[check.id]
  return (
    <SettingsBlock className='grid gap-2'>
      <div className='flex min-w-0 flex-wrap items-start justify-between gap-2'>
        <h3 className='min-w-0 text-sm font-medium wrap-anywhere'>{t(`checks.${check.id}.title`)}</h3>
        <span className='inline-flex items-center gap-1.5 text-xs text-foreground-muted'>
          <span
            aria-hidden
            className={cn('size-2 rounded-full', securityAuditStatusFill[check.status])}
          />
          {t(`status.${check.status}`)}
        </span>
      </div>
      <p className='text-sm text-foreground-muted'>{result(securityAuditResultKey(check))}</p>
      {check.observed ? (
        <p className='min-w-0 text-xs text-foreground-muted wrap-anywhere'>
          {t('observed')} <code className='font-mono text-foreground'>{check.observed}</code>
        </p>
      ) : null}
      {showChange ? <p className='text-sm'>{t(`checks.${check.id}.change`)}</p> : null}
      {showChange && settingsLink ? (
        <Link
          className='w-fit text-sm text-primary underline-offset-2 hover:underline'
          href={settingsLink.href}
        >
          {t(`settingsLink.${settingsLink.label}`)}
        </Link>
      ) : null}
      {snippet ? (
        <Snippet
          label={t(`snippet.${snippet.kind}`)}
          text={snippet.text}
        />
      ) : null}
    </SettingsBlock>
  )
}
