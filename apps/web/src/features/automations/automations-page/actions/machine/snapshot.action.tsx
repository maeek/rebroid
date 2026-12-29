import {
  libvirtNamePattern,
  snapshotDescriptionMaxLength,
  snapshotNameMaxLength
} from '@rebroid/core/virtual-machines/limits'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { TextField } from '../shared/action-fields'
import { normalizeStringInput, stringInputValue } from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

type EditorProps = Pick<AutomationActionEditorProps, 'input' | 'patchInput'>

/** An example value, the same in every language. */
const exampleName = 'before-update'

function SnapshotNameField({ input, patchInput, description }: EditorProps & { description: string }) {
  const t = useTranslations('automationActions.snapshot')
  const name = stringInputValue(input, 'name')
  return (
    <TextField
      verbatim
      field='name'
      label={t('name')}
      placeholder={exampleName}
      maxLength={snapshotNameMaxLength}
      className='font-mono'
      description={description}
      error={name && !libvirtNamePattern.test(name) ? t('invalidName') : undefined}
      value={name}
      onChange={value => patchInput({ name: value })}
    />
  )
}

function CreateSnapshotEditor({ input, patchInput }: EditorProps) {
  const t = useTranslations('automationActions.snapshot')
  return (
    <>
      <SnapshotNameField
        input={input}
        patchInput={patchInput}
        description={t('createNameDescription')}
      />
      <TextField
        multiline
        field='description'
        label={t('description')}
        maxLength={snapshotDescriptionMaxLength}
        value={stringInputValue(input, 'description')}
        onChange={value => patchInput({ description: value || undefined })}
      />
    </>
  )
}

function RevertSnapshotEditor({ input, patchInput }: EditorProps) {
  const t = useTranslations('automationActions.snapshot')
  return (
    <>
      <Notice
        tone='warning'
        title={t('revertTitle')}
        description={t('revertWarning')}
      />
      <SnapshotNameField
        input={input}
        patchInput={patchInput}
        description={t('revertNameDescription')}
      />
    </>
  )
}

function DeleteSnapshotEditor({ input, patchInput }: EditorProps) {
  const t = useTranslations('automationActions.snapshot')
  return (
    <>
      <Notice
        tone='warning'
        title={t('deleteTitle')}
        description={t('deleteWarning')}
      />
      <SnapshotNameField
        input={input}
        patchInput={patchInput}
        description={t('revertNameDescription')}
      />
    </>
  )
}

export const createSnapshotAction: AutomationActionDefinition = {
  uses: 'machine.createSnapshot',
  iconKey: 'camera',
  defaultInput: () => ({ name: '' }),
  normalizeInput: input => normalizeStringInput(input, 'name'),
  summary: (input, t) => stringInputValue(input, 'name') || t('snapshot.summaryEmpty'),
  Editor: CreateSnapshotEditor
}

export const revertSnapshotAction: AutomationActionDefinition = {
  uses: 'machine.revertSnapshot',
  iconKey: 'restore',
  defaultInput: () => ({ name: '' }),
  normalizeInput: input => normalizeStringInput(input, 'name'),
  summary: (input, t) => {
    const name = stringInputValue(input, 'name')
    return name ? t('snapshot.revertSummary', { name }) : t('snapshot.summaryEmpty')
  },
  Editor: RevertSnapshotEditor
}

export const deleteSnapshotAction: AutomationActionDefinition = {
  uses: 'machine.deleteSnapshot',
  iconKey: 'trash',
  defaultInput: () => ({ name: '' }),
  normalizeInput: input => normalizeStringInput(input, 'name'),
  summary: (input, t) => stringInputValue(input, 'name') || t('snapshot.summaryEmpty'),
  Editor: DeleteSnapshotEditor
}
