'use client'

import { useState } from 'react'
import { IconAdjustmentsHorizontal } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ChoiceTiles, ChoiceTilesPlaceholder, type ChoiceTile } from '@/components/ui/choice-tiles'
import { Section } from '@/components/ui/section'
import { machineIconFor } from '@/shared/model/virtual-machines/os-preset-icons'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { byUse, isUsedUp } from './template-choice'
import { useTemplateSpec } from './use-template-spec'
import type { VirtualMachineTemplate } from '@/shared/contracts/virtual-machines'

/** The choice without a template. Ids of templates are UUIDs. */
const scratch = 'scratch'

const tilesClassName = 'sm:grid-cols-2 2xl:grid-cols-3'

/** Three rows on a wide page. */
const firstTiles = 9

/** What a new machine starts from: nothing, for administrators, or one of the templates. */
export const StartFromSection = ({
  templates,
  chosen,
  mayStartFromScratch,
  disabled,
  onChoose
}: {
  templates: readonly VirtualMachineTemplate[]
  chosen: VirtualMachineTemplate | null
  mayStartFromScratch: boolean
  disabled: boolean
  /** Null for a machine from scratch. */
  onChoose: (templateId: string | null) => void
}) => {
  const t = useTranslations('virtualMachines.newMachine')
  const tMore = useTranslations('sharedUi.machineChoices')
  const spec = useTemplateSpec()
  const [all, setAll] = useState(false)

  const badge = (template: VirtualMachineTemplate) => {
    const { maxPerUser, ownedByCaller, enabled } = template
    if (!enabled) return <Badge variant='neutral'>{t('hidden')}</Badge>
    if (maxPerUser === null) return undefined
    return isUsedUp(template) ? (
      <Badge variant='warning'>{t('limitReached')}</Badge>
    ) : (
      <Badge variant='neutral'>{t('used', { used: String(ownedByCaller), limit: String(maxPerUser) })}</Badge>
    )
  }
  const options: ChoiceTile<string>[] = byUse(templates).map(template => ({
    value: template.id,
    title: template.name,
    detail: spec(template),
    badge: badge(template),
    disabled: isUsedUp(template),
    leading: (
      <MachineIconTile
        icon={machineIconFor(template.summary.osPreset)}
        name={template.name}
      />
    )
  }))
  if (mayStartFromScratch)
    options.unshift({
      value: scratch,
      title: t('scratch'),
      detail: t('scratchDescription'),
      leading: <IconAdjustmentsHorizontal />
    })
  const chosenAt = options.findIndex(({ value }) => value === chosen?.id)
  const shown =
    all || options.length <= firstTiles || chosenAt >= firstTiles ? options : options.slice(0, firstTiles - 1)

  return (
    <Section
      surface='panel'
      title={t('startFrom')}
      contentClassName='grid gap-3'
    >
      <ChoiceTiles
        label={t('startFrom')}
        value={chosen?.id ?? (mayStartFromScratch ? scratch : undefined)}
        options={shown}
        disabled={disabled}
        className={tilesClassName}
        onValueChange={value => onChoose(value === scratch ? null : value)}
      />
      {shown.length < options.length ? (
        <Button
          type='button'
          variant='ghost'
          className='justify-self-start'
          onClick={() => setAll(true)}
        >
          {tMore('more', { count: options.length - shown.length })}
        </Button>
      ) : null}
    </Section>
  )
}

const loadingTiles = ['first', 'second', 'third'].map(value => ({ value, title: '\u00A0', detail: '\u00A0' }))

/** One row of choices, until it is known how many there are. */
export const StartFromLoading = () => {
  const t = useTranslations('virtualMachines.newMachine')
  return (
    <Section
      surface='panel'
      title={t('startFrom')}
    >
      <ChoiceTilesPlaceholder
        options={loadingTiles}
        className={tilesClassName}
      />
    </Section>
  )
}
