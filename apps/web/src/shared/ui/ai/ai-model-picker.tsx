'use client'

import { useId, useState, type ReactNode } from 'react'
import { IconAdjustmentsHorizontal } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DisclosureChevron } from '@/components/ui/disclosure'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { AiModelCatalogFields } from './ai-model-catalog-fields'
import { AiModelMenu } from './ai-model-menu'
import { AiModelPickerHealthFooter, AiModelPickerReadonlyChip, AiModelPickerTrigger } from './ai-model-picker-parts'
import type { AutomationAiModelCatalogProvider, AutomationAiProviderHealth } from '@/shared/contracts/ai-provider'

type CatalogModel = AutomationAiModelCatalogProvider['models'][number]

export const AiModelPicker = ({
  catalog,
  selectedProvider,
  selectedModel,
  selectedVisionProvider,
  selectedVisionModel,
  visionCatalog = [],
  health,
  isCheckingHealth = false,
  defaultOpen,
  trigger,
  advanced,
  onSelectModel,
  onVisionProviderChange,
  onVisionModelChange,
  onRecheckHealth
}: {
  catalog: AutomationAiModelCatalogProvider[]
  selectedProvider?: AutomationAiModelCatalogProvider
  selectedModel?: CatalogModel
  selectedVisionProvider?: AutomationAiModelCatalogProvider
  selectedVisionModel?: CatalogModel
  visionCatalog?: AutomationAiModelCatalogProvider[]
  health?: AutomationAiProviderHealth | null
  isCheckingHealth?: boolean
  defaultOpen?: boolean
  trigger?: ReactNode
  advanced?: ReactNode
  onSelectModel: (providerId: string, modelId: string) => void
  onVisionProviderChange?: (providerId: string) => void
  onVisionModelChange?: (modelId: string) => void
  onRecheckHealth?: () => void
}) => {
  const t = useTranslations('sharedUi.aiModel')
  const [open, setOpen] = useState(defaultOpen ?? false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const settingsId = useId()
  const changeOpen = (next: boolean) => {
    setOpen(next)
    if (!next) setSettingsOpen(false)
  }
  const hasVisionPicker = Boolean(onVisionProviderChange && onVisionModelChange)
  const showReadOnlyPlannerChip =
    !trigger &&
    !hasVisionPicker &&
    !advanced &&
    !onRecheckHealth &&
    catalog.length === 1 &&
    (selectedProvider?.models.length ?? 0) <= 1

  if (showReadOnlyPlannerChip) {
    return (
      <AiModelPickerReadonlyChip
        selectedProvider={selectedProvider}
        selectedModel={selectedModel}
        health={health}
        isCheckingHealth={isCheckingHealth}
      />
    )
  }

  return (
    <Popover
      open={open}
      onOpenChange={changeOpen}
    >
      {trigger ? (
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      ) : (
        <PopoverTrigger asChild>
          <AiModelPickerTrigger
            selectedModel={selectedModel}
            health={health}
            isCheckingHealth={isCheckingHealth}
          />
        </PopoverTrigger>
      )}
      <PopoverContent
        side='top'
        align='end'
        aria-label={t('choose')}
        className='max-h-[var(--available-height)] w-[min(calc(100vw-2rem),19rem)] overflow-y-auto transform-gpu overscroll-contain p-2'
      >
        <div className='grid gap-2'>
          <AiModelMenu
            catalog={catalog}
            providerId={selectedProvider?.id}
            modelId={selectedModel?.id}
            onSelect={(providerId, modelId) => {
              onSelectModel(providerId, modelId)
              changeOpen(false)
            }}
          />
          {selectedModel && (advanced || (hasVisionPicker && visionCatalog.length > 0) || onRecheckHealth) ? (
            <div className='border-t border-control-border/35 pt-1'>
              <Button
                variant='ghost'
                type='button'
                aria-expanded={settingsOpen}
                aria-controls={settingsId}
                className='h-auto min-h-9 w-full justify-start gap-2 px-2 text-sm font-normal text-foreground-muted touch:min-h-11'
                onClick={() => setSettingsOpen(value => !value)}
              >
                <IconAdjustmentsHorizontal
                  aria-hidden
                  className='size-4'
                />
                {t('runSettings')}
                <DisclosureChevron
                  open={settingsOpen}
                  className='ml-auto size-4'
                />
              </Button>
              <div
                id={settingsId}
                hidden={!settingsOpen}
              >
                {settingsOpen ? (
                  <div className='grid gap-3 px-2 pb-2 pt-2'>
                    {visionCatalog.length > 0 && onVisionProviderChange && onVisionModelChange ? (
                      <AiModelCatalogFields
                        vision
                        catalog={visionCatalog}
                        selectedProvider={selectedVisionProvider}
                        selectedModel={selectedVisionModel}
                        onProviderChange={onVisionProviderChange}
                        onModelChange={onVisionModelChange}
                      />
                    ) : null}
                    {advanced}
                    <AiModelPickerHealthFooter
                      health={health}
                      isCheckingHealth={isCheckingHealth}
                      selectedModel={selectedModel}
                      onRecheckHealth={onRecheckHealth}
                    />
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
