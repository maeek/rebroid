'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { isSecretVariable } from '@/shared/model/secret-values'
import { DetailFields } from '@/shared/ui/detail-fields'
import { ShowSecretsSwitch, variableField } from '@/shared/ui/masked-value/masked-value'
import { PlatformDetailPanel } from '@/shared/ui/platform/platform-detail-panel'

/** Named values, such as environment variables or the options of a driver, with the secrets among them covered. */
export const VariablesPanel = ({
  title,
  summary,
  variables
}: {
  title: string
  summary: string
  variables: readonly { name: string; value: string }[]
}) => {
  const t = useTranslations('platformDetails.labels')
  const [secretsShown, setSecretsShown] = useState(false)
  return (
    <PlatformDetailPanel
      title={title}
      phoneOpen={false}
      summary={summary}
      actions={
        variables.some(({ name, value }) => isSecretVariable(name, value)) ? (
          <ShowSecretsSwitch
            shown={secretsShown}
            onShownChange={setSecretsShown}
          />
        ) : undefined
      }
    >
      <DetailFields
        fields={variables.map(variable => variableField({ ...variable, shown: secretsShown, empty: t('emptyValue') }))}
      />
    </PlatformDetailPanel>
  )
}

/** Options that a network or a volume was created with. Most have none. */
export const DriverOptionsPanel = ({ options }: { options: Record<string, string> }) => {
  const t = useTranslations('platformDetails.network')
  const variables = Object.entries(options).map(([name, value]) => ({ name, value }))
  if (!variables.length) return null
  return (
    <VariablesPanel
      title={t('driverOptions')}
      summary={t('optionCount', { count: variables.length })}
      variables={variables}
    />
  )
}
