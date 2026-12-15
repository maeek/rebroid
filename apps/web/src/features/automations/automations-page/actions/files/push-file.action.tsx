import { useEffect, useRef, useState } from 'react'
import { actionInputBinding } from '@rebroid/core/automation/command-registry'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { workflowInputKey } from '../../steps/value-ref/workflow-input-key'
import { TextField } from '../shared/action-fields'
import { AdvancedActionFields } from '../shared/advanced-action-fields'
import { normalizeStringInput, stringInputValue } from '../shared/input-values'
import type { AutomationActionDefinition } from '../automation-action-definition'

/** An example value, the same in every language. */
const destinationPathExample = '/sdcard/Download/example.txt…'

export const pushFileAction: AutomationActionDefinition = {
  uses: 'android.pushFile',
  category: 'Files',
  iconKey: 'file-import',
  defaultInput: () => ({ path: '', contentBase64: '' }),
  normalizeInput: input => ({
    ...normalizeStringInput(input, 'path'),
    ...normalizeStringInput(input, 'contentBase64')
  }),
  summary: (input, t) => stringInputValue(input, 'path') || t('files.pushSummaryEmpty'),
  renderEditor: props => <PushFileFields {...props} />
}

function PushFileFields({ input, patchInput }: Parameters<AutomationActionDefinition['renderEditor']>[0]) {
  const t = useTranslations('automationActions')
  const [file, setFile] = useState<{ name: string; size: number; content: string }>()
  const [error, setError] = useState<string>()
  const activeReader = useRef<FileReader | null>(null)
  const applyInput = useRef(patchInput)
  useEffect(() => {
    applyInput.current = patchInput
  }, [patchInput])
  useEffect(() => () => activeReader.current?.abort(), [])
  const variable = workflowInputKey(input.contentBase64)
  const linked = actionInputBinding(input.contentBase64)
  const contents = stringInputValue(input, 'contentBase64')
  let contentSummary = contents ? t('files.embedded') : undefined
  if (linked) contentSummary = t('files.stepOutput')
  if (variable) contentSummary = t('files.variable', { variable })
  return (
    <div className='grid gap-3'>
      <TextField
        field='path'
        label={t('files.destination')}
        placeholder={destinationPathExample}
        error={
          typeof input.path === 'string' && input.path && !input.path.startsWith('/')
            ? t('fields.absolutePath')
            : undefined
        }
        value={stringInputValue(input, 'path')}
        onChange={value => patchInput({ path: value })}
      />
      <FormField
        label={t('files.chooseFile')}
        description={t('files.chooseFileDescription')}
        error={error}
        layout='vertical'
      >
        <Input
          type='file'
          onChange={event => {
            const selected = event.currentTarget.files?.[0]
            if (!selected) return
            event.currentTarget.value = ''
            activeReader.current?.abort()
            if (selected.size > 2_000_000) {
              setError(t('files.tooLarge'))
              return
            }
            setError(undefined)
            const reader = new FileReader()
            activeReader.current = reader
            reader.onerror = () => setError(t('files.readFailed'))
            reader.onload = () => {
              if (typeof reader.result !== 'string') return
              const content = reader.result.slice(reader.result.indexOf(',') + 1)
              setFile({ name: selected.name, size: selected.size, content })
              applyInput.current({ contentBase64: content })
            }
            reader.readAsDataURL(selected)
          }}
        />
      </FormField>
      {file && contents === file.content ? (
        <p className='break-words text-sm text-foreground-muted'>
          {t('files.chosenFile', { name: file.name, size: file.size })}
        </p>
      ) : null}
      <AdvancedActionFields
        label={t('files.advanced')}
        open={Boolean(variable || linked)}
        summary={contentSummary}
      >
        <TextField
          multiline
          field='contentBase64'
          label={t('files.contents')}
          description={t('files.contentsDescription')}
          className='font-mono'
          value={contents}
          onChange={value => patchInput({ contentBase64: value })}
        />
      </AdvancedActionFields>
    </div>
  )
}
