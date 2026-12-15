import { normalizeIpv4Cidr } from '@rebroid/core/firewall/policy'
import { useTranslations } from 'next-intl'
import { TextField } from '../shared/action-fields'
import { stringInputValue } from '../shared/input-values'
import type { AutomationActionEditorProps } from '../automation-action-definition'

export function CidrActionFields({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions.network')
  const cidr = stringInputValue(input, 'cidr')
  const normalized = normalizeIpv4Cidr(cidr)
  return (
    <TextField
      field='cidr'
      label={t('cidrLabel')}
      placeholder={t('cidrPlaceholder')}
      className='font-mono'
      description={normalized && normalized !== cidr ? t('cidrNormalized', { cidr: normalized }) : undefined}
      error={cidr && !normalized ? t('cidrInvalid') : undefined}
      value={cidr}
      onChange={value => patchInput({ cidr: value })}
    />
  )
}
