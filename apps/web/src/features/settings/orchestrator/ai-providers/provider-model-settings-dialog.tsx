import { useTranslations } from 'next-intl'
import { GradientSparklesIcon } from '@/components/icons/gradient-sparkles-icon'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useDialogPayload } from '@/hooks/use-dialog-payload'
import { ProviderModelPurposes } from './provider-model-purposes'
import { ProviderNumberField } from './provider-number-field'
import type { ProviderModelRow } from './provider-form-model'
import type { AutomationAiProvider, AutomationAiProviderModel } from '@/shared/contracts/ai-provider'

export const ProviderModelSettingsDialog = ({
  model: currentModel,
  baseline,
  provider,
  onClose,
  onChange
}: {
  model: ProviderModelRow | null
  baseline?: AutomationAiProviderModel
  provider: Pick<AutomationAiProvider, 'kind' | 'protocol'>
  onClose: () => void
  onChange: (index: number, patch: Partial<AutomationAiProviderModel>) => void
}) => {
  const t = useTranslations('settingsOrchestrator.ai.modelSettings')
  const { payload: model, onOpenChangeComplete } = useDialogPayload(currentModel)
  const settings = model?.settings ?? {}
  const openAi = provider.kind === 'openai'
  const nativeOllama = provider.protocol === 'ollama-native-chat'
  const updateSettings = (patch: Partial<AutomationAiProviderModel['settings']>) => {
    if (!model) return
    onChange(model.index, { settings: { ...settings, ...patch } })
  }

  return (
    <FieldChangesProvider
      value={
        model
          ? {
              ...model,
              label: model.label.trim() || model.id,
              settings: { ...model.settings, thinkingMode: model.settings?.thinkingMode ?? 'provider-default' }
            }
          : null
      }
      baseline={
        baseline
          ? {
              ...baseline,
              label: baseline.label.trim() || baseline.id,
              settings: { ...baseline.settings, thinkingMode: baseline.settings?.thinkingMode ?? 'provider-default' }
            }
          : null
      }
    >
      <Dialog
        open={Boolean(currentModel)}
        onOpenChangeComplete={onOpenChangeComplete}
        onOpenChange={open => {
          if (!open) onClose()
        }}
      >
        <DialogContent
          data-editor-dialog=''
          className={
            openAi
              ? 'flex flex-col overflow-hidden sm:max-w-xl'
              : 'flex flex-col overflow-hidden sm:max-w-3xl lg:max-w-4xl'
          }
        >
          <DialogHeader className='shrink-0 pr-6'>
            <DialogTitle className='flex items-center gap-2'>
              <GradientSparklesIcon className='size-5' />
              {t('title')}
            </DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>
          {model ? (
            <div className='scrollbar-thin -mx-2 grid min-h-0 min-w-0 content-start gap-6 overflow-y-auto transform-gpu px-3 py-1'>
              <div className='grid items-start gap-4'>
                <FormField
                  controlId='provider-model-display-name'
                  label={t('displayName')}
                  field='label'
                  layout='vertical'
                  description={<span className='font-mono wrap-anywhere'>{model.id}</span>}
                >
                  <Input
                    value={model.label}
                    onChange={event => onChange(model.index, { label: event.target.value })}
                  />
                </FormField>
                <ProviderModelPurposes
                  roles={model.roles}
                  onChange={roles => onChange(model.index, { roles })}
                />
              </div>
              <Section
                surface='plain'
                title={openAi ? t('customInstructions') : t('advanced')}
                description={openAi ? undefined : t('advancedDescription')}
                collapsible
              >
                <FormField
                  controlId='provider-model-system-prompt'
                  label={t('systemPrompt')}
                  field={['settings', 'systemPrompt']}
                  description={t('systemPromptDescription')}
                  layout='vertical'
                >
                  <Textarea
                    value={settings.systemPrompt ?? ''}
                    rows={5}
                    onChange={event => updateSettings({ systemPrompt: event.target.value || null })}
                  />
                </FormField>
                {!openAi ? (
                  <div className='grid gap-x-form-column gap-y-4 sm:grid-cols-2'>
                    <FormField
                      controlId='provider-model-thinking-mode'
                      label={t('thinkingMode')}
                      field={['settings', 'thinkingMode']}
                      description={nativeOllama ? t('thinkingModeOllama') : t('thinkingModeCompatible')}
                      layout='vertical'
                    >
                      <Select
                        value={settings.thinkingMode ?? 'provider-default'}
                        onValueChange={thinkingMode =>
                          updateSettings({
                            thinkingMode
                          })
                        }
                      >
                        <SelectTrigger
                          id='provider-model-thinking-mode'
                          className='w-full'
                          aria-describedby='provider-model-thinking-mode-description'
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value='disabled'>{t('thinkingModes.disabled')}</SelectItem>
                          <SelectItem value='bounded'>
                            {nativeOllama ? t('thinkingModes.enabled') : t('thinkingModes.bounded')}
                          </SelectItem>
                          <SelectItem value='provider-default'>{t('thinkingModes.providerDefault')}</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormField>
                    {!nativeOllama ? (
                      <ProviderNumberField
                        controlId='provider-model-reasoning-budget'
                        label={t('reasoningBudget')}
                        description={t('reasoningBudgetDescription')}
                        value={settings.reasoningBudgetTokens}
                        field={['settings', 'reasoningBudgetTokens']}
                        min={0}
                        max={32768}
                        step={64}
                        onChange={reasoningBudgetTokens => updateSettings({ reasoningBudgetTokens })}
                        disabled={settings.thinkingMode !== 'bounded'}
                      />
                    ) : null}
                    <ProviderNumberField
                      controlId='provider-model-temperature'
                      label={t('temperature')}
                      description={t('temperatureDescription')}
                      value={settings.temperature}
                      field={['settings', 'temperature']}
                      min={0}
                      max={2}
                      step={0.1}
                      onChange={temperature => updateSettings({ temperature })}
                    />
                    <ProviderNumberField
                      controlId='provider-model-top-p'
                      label={t('topP')}
                      description={t('topPDescription')}
                      value={settings.topP}
                      field={['settings', 'topP']}
                      min={0}
                      max={1}
                      step={0.05}
                      onChange={topP => updateSettings({ topP })}
                    />
                    {nativeOllama ? (
                      <>
                        <ProviderNumberField
                          controlId='provider-model-top-k'
                          label={t('topK')}
                          description={t('topKDescription')}
                          value={settings.topK}
                          field={['settings', 'topK']}
                          min={0}
                          max={500}
                          step={1}
                          onChange={topK => updateSettings({ topK })}
                        />
                        <ProviderNumberField
                          controlId='provider-model-context-length'
                          label={t('contextLength')}
                          description={t('contextLengthDescription')}
                          value={settings.numCtx}
                          field={['settings', 'numCtx']}
                          min={128}
                          max={262144}
                          step={128}
                          onChange={numCtx => updateSettings({ numCtx })}
                        />
                        <ProviderNumberField
                          controlId='provider-model-repeat-penalty'
                          label={t('repeatPenalty')}
                          description={t('repeatPenaltyDescription')}
                          value={settings.repeatPenalty}
                          field={['settings', 'repeatPenalty']}
                          min={0}
                          max={4}
                          step={0.05}
                          onChange={repeatPenalty => updateSettings({ repeatPenalty })}
                        />
                        <ProviderNumberField
                          controlId='provider-model-seed'
                          label={t('seed')}
                          description={t('seedDescription')}
                          value={settings.seed}
                          field={['settings', 'seed']}
                          step={1}
                          onChange={seed => updateSettings({ seed })}
                        />
                      </>
                    ) : null}
                  </div>
                ) : null}
                {!openAi && nativeOllama ? (
                  <FormField
                    controlId='provider-model-keep-alive'
                    label={t('keepAlive')}
                    field={['settings', 'keepAlive']}
                    description={t('keepAliveDescription')}
                    layout='vertical'
                  >
                    <Input
                      value={settings.keepAlive ?? ''}
                      placeholder={'5m'}
                      onChange={event => updateSettings({ keepAlive: event.target.value || null })}
                    />
                  </FormField>
                ) : null}
              </Section>
            </div>
          ) : null}
          <DialogFooter className='shrink-0'>
            <DialogClose asChild>
              <Button type='button'>{t('done')}</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </FieldChangesProvider>
  )
}
