'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { parse, stringify } from 'yaml'
import { Notice } from '@/components/ui/notice'
import { getActionUiStateFromInput, normalizeActionInput } from '../../actions/action-registry'
import { AutomationMonacoYamlEditor } from '../../editor/monaco-yaml/automation-monaco-yaml-editor'
import { buildAutomationActionInputYamlSchema } from '../../editor/monaco-yaml/schema/automation-yaml-schema'
import { parseStepInput } from '../shared/automation-step-utils'
import type { AutomationActionStepForm } from '../../editor/builder-utils'
import type { AutomationCommand } from '@/shared/contracts/automation'

export function AutomationStepYamlEditor({
  step,
  command,
  onChange
}: {
  step: AutomationActionStepForm
  command?: AutomationCommand
  onChange: (step: AutomationActionStepForm) => void
}) {
  const t = useTranslations('automationSteps.yaml')
  const [yaml, setYaml] = useState(() => stringify(parseStepInput(step), { lineWidth: 0 }).trimEnd())
  const [error, setError] = useState<string | null>(null)
  const schema = useMemo(() => buildAutomationActionInputYamlSchema(command), [command])
  const modelUri = useMemo(() => `file:///rebroid-action-${step.clientKey.replaceAll(':', '-')}.yaml`, [step.clientKey])
  const appliedInput = useRef({ clientKey: step.clientKey, withJson: step.withJson })

  useEffect(() => {
    if (appliedInput.current.clientKey === step.clientKey && appliedInput.current.withJson === step.withJson) return
    appliedInput.current = { clientKey: step.clientKey, withJson: step.withJson }
    setYaml(stringify(parseStepInput(step), { lineWidth: 0 }).trimEnd())
    setError(null)
  }, [step])

  const changeYaml = (nextYaml: string) => {
    setYaml(nextYaml)
    try {
      const parsed = parse(nextYaml || '{}') as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setError(t('notAnObject'))
        return
      }
      const normalized = normalizeActionInput(step.uses, parsed as Record<string, unknown>)
      const withJson = JSON.stringify(normalized, null, 2)
      appliedInput.current = { clientKey: step.clientKey, withJson }
      setError(null)
      onChange({
        ...step,
        withJson,
        uiState: { ...(step.uiState ?? {}), ...getActionUiStateFromInput(step.uses, normalized) }
      })
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : t('invalid'))
    }
  }

  return (
    <div className='grid gap-3'>
      <div className='flex items-center gap-3'>
        <div className='text-sm font-medium'>{t('title')}</div>
      </div>
      <AutomationMonacoYamlEditor
        value={yaml}
        schema={schema}
        modelUri={modelUri}
        ariaLabel={t('label')}
        className='h-44 !min-h-44'
        onChange={changeYaml}
        onValidationChange={(nextValid: boolean, messages: string[]) => {
          if (!nextValid && messages[0]) setError(messages[0])
          else if (nextValid && error && canParseYamlObject(yaml)) setError(null)
        }}
      />
      {error ? (
        <Notice
          tone='danger'
          title={error}
        />
      ) : null}
    </div>
  )
}

const canParseYamlObject = (yaml: string) => {
  try {
    const parsed = parse(yaml || '{}') as unknown
    return !!parsed && typeof parsed === 'object' && !Array.isArray(parsed)
  } catch {
    return false
  }
}
