'use client'

import { IconAdjustmentsHorizontal } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useShellUser } from '@/shared/model/shell-user-context'
import { machineIconFor } from '@/shared/model/virtual-machines/os-preset-icons'
import { pagePath } from '@/shared/navigation/path'
import {
  ChoiceIcon,
  choiceGlyphClassName,
  choiceRows,
  ChoicesLoading,
  ChoicesNote,
  choiceTileClassName,
  firstChoices,
  MachineChoice,
  MoreChoices
} from '@/shared/ui/machine-choice-card'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { byUse, newMachineFromTemplateHref } from './template-choice'
import { useMachineTemplates, type MachineTemplatesRead } from './use-machine-templates'

/** What a new virtual machine can start from on the New page. Only administrators make one from scratch. */
export const VirtualMachineChoices = ({ templates: source }: { templates?: MachineTemplatesRead }) => {
  const t = useTranslations('virtualMachines')
  const administrator = useShellUser()?.isPlatformAdmin ?? false
  const { templates, outdated, failure } = useMachineTemplates(source)
  const rows = administrator ? choiceRows - 1 : choiceRows
  const { shown, more } = firstChoices(byUse(templates ?? []), rows)
  return (
    <>
      {administrator ? (
        <MachineChoice
          leading={<ChoiceIcon Icon={IconAdjustmentsHorizontal} />}
          title={t('newMachine.scratch')}
          href={pagePath('/machines/new/vm')}
        />
      ) : null}
      {shown.map(template => (
        <MachineChoice
          key={template.id}
          leading={
            <MachineIconTile
              icon={machineIconFor(template.summary.osPreset)}
              name={template.name}
              className={choiceTileClassName}
              glyphClassName={choiceGlyphClassName}
            />
          }
          title={template.name}
          href={newMachineFromTemplateHref(template)}
        />
      ))}
      <MoreChoices
        count={more}
        href={pagePath('/machines/new/vm')}
      />
      {shown.length === 0 && outdated ? <ChoicesLoading count={rows} /> : null}
      {failure ? <ChoicesNote>{t('templates.loadFailureTitle')}</ChoicesNote> : null}
      {templates?.length === 0 && !outdated && !administrator ? (
        <ChoicesNote>{t('newMachine.empty')}</ChoicesNote>
      ) : null}
    </>
  )
}
