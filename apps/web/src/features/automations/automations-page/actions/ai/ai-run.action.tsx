'use client'

import { useCallback, useMemo } from 'react'
import { aiCapabilityEffect } from '@rebroid/core/automation/ai-run'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox'
import { useCatalogLabel } from '@/i18n/catalog'
import { automationActionPresentation } from '@/shared/model/workflow-action-presentation'
import { AiModelCatalogFields } from '@/shared/ui/ai/ai-model-catalog-fields'
import { AiModelPickerHealthFooter } from '@/shared/ui/ai/ai-model-picker-parts'
import { useAiModelCatalogSelection } from '@/shared/ui/ai/use-ai-model-catalog-selection'
import { NumberField, SelectField, TextField } from '../shared/action-fields'
import { AdvancedActionFields } from '../shared/advanced-action-fields'
import {
  defaultAiRunCapabilities,
  defaultAiRunInput,
  numberValue,
  selectableAiRunCommands,
  stringArrayValue,
  stringValue,
  summarizeAiRunInput
} from './ai-run.model'
import type { AutomationActionDefinition } from '../automation-action-definition'
import type { AiModelRole } from '@/shared/model/ai-model-catalog'

export const aiRunAction: AutomationActionDefinition = {
  uses: 'ai.run',
  category: 'AI',
  iconKey: 'sparkles',
  defaultInput: defaultAiRunInput,
  summary: summarizeAiRunInput,
  renderEditor: props => <AiRunEditor {...props} />
}

const AiRunEditor = ({ commands, input, patchInput }: Parameters<AutomationActionDefinition['renderEditor']>[0]) => {
  const t = useTranslations('automationActions.aiRun')
  const tFields = useTranslations('automationActions.fields')
  const catalogLabel = useCatalogLabel()
  const providerId = stringValue(input, 'providerId')
  const modelId = stringValue(input, 'modelId')
  const visionProviderId = stringValue(input, 'visionProviderId')
  const visionModelId = stringValue(input, 'visionModelId')
  const capabilities = Array.isArray(input.capabilities) ? stringArrayValue(input, 'capabilities') : undefined
  const canAllowShell = commands.some(command => command.uses === 'android.adbShell')
  const selectableCommands = useMemo(() => selectableAiRunCommands(commands), [commands])
  const effectLabel = (uses: string) => {
    const effect = aiCapabilityEffect(uses)
    return effect && t(`capabilityEffects.${effect}`)
  }
  const selectedCapabilities = capabilities ?? defaultAiRunCapabilities(selectableCommands)
  const loadCatalog = useCallback(
    () =>
      import('@/server/orchestrator/settings/actions').then(({ listAutomationAiModelCatalogAction }) =>
        listAutomationAiModelCatalogAction()
      ),
    []
  )
  const checkModelHealth = useCallback(
    (nextProviderId: string, nextModelId: string, role: AiModelRole) =>
      import('@/server/orchestrator/settings/actions').then(({ checkAutomationAiProviderHealthAction }) =>
        checkAutomationAiProviderHealthAction(nextProviderId, nextModelId, role)
      ),
    []
  )
  const modelSelection = useAiModelCatalogSelection({
    checkHealth: checkModelHealth,
    role: 'controller',
    loadCatalog,
    modelId,
    onSelectionChange: patchInput,
    providerId,
    visionModelId,
    selectionMode: 'explicit',
    visionProviderId
  })
  const unavailableModels = [
    { id: providerId, selected: modelSelection.selectedProvider?.id, label: t('controlProvider') },
    { id: modelId, selected: modelSelection.selectedModel?.id, label: t('controlModel') },
    { id: visionProviderId, selected: modelSelection.selectedVisionProvider?.id, label: t('visionProvider') },
    { id: visionModelId, selected: modelSelection.selectedVisionModel?.id, label: t('visionModel') }
  ].filter(({ id, selected }) => id && id !== selected)

  return (
    <div className='grid gap-5'>
      <TextField
        multiline
        field='prompt'
        label={t('task')}
        placeholder={t('taskPlaceholder')}
        value={stringValue(input, 'prompt')}
        onChange={prompt => patchInput({ prompt })}
      />
      {!modelSelection.isLoadingCatalog && unavailableModels.length > 0 && (
        <p
          className='text-sm text-foreground-muted'
          role='status'
        >
          {t('unavailable', {
            models: unavailableModels.map(({ id, label }) => t('unavailableModel', { label, id })).join(', ')
          })}
        </p>
      )}
      <p className='text-sm text-foreground-muted'>
        {t('currentModel', { model: modelSelection.selectedModel?.id ?? (modelId || t('workflowDefault')) })}
      </p>
      <FormField
        label={t('capabilities')}
        description={t('capabilitiesDescription')}
        layout='vertical'
        resetAction={
          capabilities === undefined
            ? undefined
            : {
                label: t('resetCapabilities'),
                onReset: () => patchInput({ capabilities: undefined })
              }
        }
      >
        {capabilities === undefined ? (
          <Button
            type='button'
            variant='secondary'
            size='sm'
            aria-label={t('customize')}
            onClick={() => patchInput({ capabilities: selectedCapabilities })}
          >
            {t('customize')}
          </Button>
        ) : (
          <MultiSelectCombobox
            value={selectedCapabilities}
            options={selectableCommands
              .map(command => ({
                value: command.uses,
                label: catalogLabel(
                  'action',
                  command.uses,
                  automationActionPresentation[command.uses]?.[1] ?? command.label
                ),
                description: catalogLabel('actionDescription', command.uses, command.description),
                keywords: [command.uses],
                group: effectLabel(command.uses)
              }))
              .concat(
                selectedCapabilities
                  .filter(uses => !selectableCommands.some(command => command.uses === uses))
                  .map(uses => ({
                    value: uses,
                    label: uses,
                    description: t('capabilityUnavailable'),
                    keywords: [uses],
                    group: effectLabel(uses)
                  }))
              )}
            placeholder={t('searchCapabilities')}
            onValueChange={next => patchInput({ capabilities: next })}
          />
        )}
      </FormField>
      <AdvancedActionFields
        label={t('advanced')}
        summary={providerId || modelId || visionProviderId || visionModelId ? tFields('modelOverrides') : undefined}
        open={unavailableModels.length > 0 && !modelSelection.isLoadingCatalog}
      >
        <div className='grid gap-3'>
          <AiModelCatalogFields
            catalog={modelSelection.primaryCatalog}
            selectedProvider={modelSelection.selectedProvider}
            selectedModel={modelSelection.selectedModel}
            isLoadingCatalog={modelSelection.isLoadingCatalog}
            onProviderChange={modelSelection.selectPrimaryModel}
            onModelChange={nextModelId => patchInput({ modelId: nextModelId })}
          />
          <AiModelCatalogFields
            vision
            catalog={modelSelection.visionCatalog}
            selectedProvider={modelSelection.selectedVisionProvider}
            selectedModel={modelSelection.selectedVisionModel}
            onProviderChange={modelSelection.setVisionProviderId}
            onModelChange={modelSelection.setVisionModelId}
          />
        </div>
        <AiModelPickerHealthFooter
          health={modelSelection.health}
          isCheckingHealth={modelSelection.isCheckingHealth}
          selectedModel={modelSelection.selectedModel}
          onRecheckHealth={() => void modelSelection.recheckHealth()}
        />
        <div className='grid grid-cols-[repeat(auto-fit,minmax(min(14rem,100%),1fr))] gap-x-form-column gap-y-4'>
          <SelectField
            label={t('agentMode')}
            value={stringValue(input, 'agentMode') || 'adaptive'}
            options={[
              { value: 'adaptive', label: t('adaptive') },
              { value: 'controller', label: t('controller') },
              { value: 'planned', label: t('planned') }
            ]}
            onChange={agentMode => patchInput({ agentMode })}
          />
          {(input.rawShellPolicy === 'allowlisted' || canAllowShell) && (
            <SelectField
              label={t('shell')}
              value={stringValue(input, 'rawShellPolicy') || 'deny'}
              options={[
                { value: 'deny', label: t('deny') },
                ...(canAllowShell ? [{ value: 'allowlisted', label: t('allowListed') }] : [])
              ]}
              onChange={rawShellPolicy => patchInput({ rawShellPolicy })}
            />
          )}
          <NumberField
            field='maxActions'
            label={t('maxActions')}
            value={numberValue(input, 'maxActions', 20)}
            onChange={maxActions => patchInput({ maxActions })}
          />
          <NumberField
            field='timeoutMs'
            label={tFields('timeout')}
            value={numberValue(input, 'timeoutMs', 120000)}
            suffix='ms'
            onChange={timeoutMs => patchInput({ timeoutMs })}
          />
        </div>
      </AdvancedActionFields>
    </div>
  )
}
