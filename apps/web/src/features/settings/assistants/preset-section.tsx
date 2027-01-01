import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { ChoiceTiles, ChoiceTilesPlaceholder } from '@/components/ui/choice-tiles'
import { fieldValuesEqual } from '@/components/ui/field-changes'
import {
  assistantPresets,
  rulesOfPreset,
  shellOfPreset,
  type AssistantPreset
} from '@/shared/model/settings/assistant-rules'
import { SettingsBlock, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { AccessStrip } from './access-strip'
import { isShellArea, pageAreas, shellMarks, type AssistantDraft } from './assistant-areas-model'

const draftOfPreset = (preset: AssistantPreset): AssistantDraft => ({
  assistantRules: rulesOfPreset(preset),
  shell: shellOfPreset[preset]
})

/** What a starting point opens, one strip for each area. */
const PresetPicture = ({ preset }: { preset: AssistantPreset }) => {
  const { assistantRules, shell } = draftOfPreset(preset)
  return (
    <span className='flex flex-wrap gap-x-1.25 gap-y-1'>
      {pageAreas.map(area => (
        <AccessStrip
          key={area.id}
          small
          marks={
            isShellArea(area) ? shellMarks(shell) : area.rules.map(({ id }) => (assistantRules[id] ? 'works' : 'off'))
          }
        />
      ))}
    </span>
  )
}

const tilesClassName = '@min-[26rem]/settings-panel:grid-cols-2 @min-[56rem]/settings-panel:grid-cols-4'
/** The strips stand on the tile itself, as high as they need. */
const pictureClassName = 'h-auto overflow-visible rounded-none inset-ring-0 px-1.5 pt-1.5'

export const PresetSection = ({
  draft,
  disabled,
  loading,
  onChange
}: {
  draft: AssistantDraft
  disabled: boolean
  loading: boolean
  onChange: (draft: AssistantDraft) => void
}) => {
  const t = useTranslations('settingsAssistants.preset')
  const chosen = assistantPresets.find(preset => fieldValuesEqual(draftOfPreset(preset), draft))
  const options = assistantPresets.map(value => ({
    value,
    title: t(`${value}.name`),
    detail: t(`${value}.description`),
    preview: <PresetPicture preset={value} />
  }))
  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
      actions={!loading && chosen === undefined ? <Badge>{t('custom')}</Badge> : undefined}
    >
      <SettingsBlock>
        {loading ? (
          <ChoiceTilesPlaceholder
            options={options}
            className={tilesClassName}
            previewClassName={pictureClassName}
          />
        ) : (
          <ChoiceTiles
            label={t('title')}
            value={chosen}
            options={options}
            disabled={disabled}
            onValueChange={preset => onChange(draftOfPreset(preset))}
            className={tilesClassName}
            previewClassName={pictureClassName}
          />
        )}
      </SettingsBlock>
    </SettingsSection>
  )
}
