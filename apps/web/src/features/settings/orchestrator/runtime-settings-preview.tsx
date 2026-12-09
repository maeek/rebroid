'use client'
import { useState } from 'react'
import { androidRenderingSettingsSchema } from '@/shared/contracts/android-rendering-settings'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { PlatformRuntimeFieldsSection } from './platform-runtime-fields-section'
import { PlatformRuntimePageLayout } from './platform-runtime-page-layout'

const changedFieldCount = (settings: object, saved: object) =>
  Object.entries(settings).filter(
    ([key, value]) => JSON.stringify(value) !== JSON.stringify(saved[key as keyof typeof saved])
  ).length

export const RuntimeSettingsPreview = () => {
  const [settings, setSettings] = useState(defaultOrchestratorUiSettings)
  const [saved, setSaved] = useState(settings)
  return (
    <PlatformRuntimePageLayout>
      <PlatformRuntimeFieldsSection
        images={[]}
        settings={settings}
        savedSettings={saved}
        onSettingsChange={patch => setSettings(current => ({ ...current, ...patch }))}
        onSubmit={event => {
          event.preventDefault()
          setSaved(settings)
        }}
        onRestore={() => {}}
        savedRenderingSettings={saved.androidRendering}
      />
      <UnsavedChangesBar
        changeCount={changedFieldCount(settings, saved)}
        saveDisabled={!androidRenderingSettingsSchema.safeParse(settings.androidRendering).success}
        form='runtime-defaults-form'
        onDiscard={() => setSettings(saved)}
      />
    </PlatformRuntimePageLayout>
  )
}
