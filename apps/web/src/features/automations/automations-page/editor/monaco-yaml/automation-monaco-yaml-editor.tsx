'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useTheme } from 'next-themes'
import { useWorkflowStepLabel } from '@/i18n/catalog'
import { loadMonaco } from '@/lib/monaco/load-monaco'
import { cn } from '@/lib/utils'
import { isDarkTheme } from '@/shared/model/theme/app-themes'
import { machineTypeWord } from '@/shared/model/workflows/workflow-machine'
import {
  codeEditorFontFamily,
  CodeEditorSurface,
  type CodeEditorMetrics,
  type CodeEditorStatus
} from '@/shared/ui/code-editor-surface'
import { useStepText } from '../../steps/shared/workflow-machine-type'
import { createEditorTextSync } from './editor-text-sync'
import { buildAutomationYamlSchema } from './schema/automation-yaml-schema'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type * as Monaco from 'monaco-editor'

const automationYamlMarkerOwner = 'rebroid-automation-yaml'
const defaultModelUri = 'file:///rebroid-automation.yaml'
const yamlMetrics: CodeEditorMetrics = { fontSize: 12, lineHeight: 18, paddingTop: 8 }

export function AutomationMonacoYamlEditor({
  value,
  commands,
  schema,
  modelUri = defaultModelUri,
  className,
  ariaLabel: ariaLabelProp,
  onChange,
  onValidationChange
}: {
  value: string
  commands?: WorkflowCommand[]
  schema?: Record<string, unknown>
  modelUri?: string
  className?: string
  ariaLabel?: string
  onChange: (value: string) => void
  onValidationChange?: (valid: boolean, messages: string[]) => void
}) {
  const t = useTranslations('automationEditor.yaml')
  const typeName = useTranslations('sharedUi.machineType')
  const stepLabel = useWorkflowStepLabel()
  const describe = useStepText()
  const ariaLabel = ariaLabelProp ?? t('editorLabel')
  const { resolvedTheme } = useTheme()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null)
  const modelRef = useRef<Monaco.editor.ITextModel | null>(null)
  const monacoRef = useRef<typeof Monaco | null>(null)
  const valueRef = useRef(value)
  const syncRef = useRef<ReturnType<typeof createEditorTextSync> | null>(null)
  const onChangeRef = useRef(onChange)
  const onValidationChangeRef = useRef(onValidationChange)
  const [status, setStatus] = useState<CodeEditorStatus>('loading')
  const unavailable = status === 'unavailable'
  const resolvedCommands = useMemo(() => commands ?? [], [commands])
  // Completions show action names and descriptions in the active language.
  const localizedCommands = useMemo(
    () =>
      resolvedCommands.map(command => ({
        ...command,
        label: stepLabel(command.uses),
        description: describe(command)
      })),
    [describe, stepLabel, resolvedCommands]
  )
  const resolvedSchema = useMemo(() => schema ?? buildAutomationYamlSchema(commands ?? []), [commands, schema])
  const monacoTheme = isDarkTheme(resolvedTheme) ? 'vs-dark' : 'vs'
  const themeRef = useRef(monacoTheme)

  useEffect(() => {
    valueRef.current = value
    onChangeRef.current = onChange
  }, [onChange, value])

  useEffect(() => {
    onValidationChangeRef.current = onValidationChange
  }, [onValidationChange])

  useEffect(() => {
    themeRef.current = monacoTheme
    monacoRef.current?.editor.setTheme(monacoTheme)
  }, [monacoTheme])

  useEffect(() => {
    if (!containerRef.current || editorRef.current || unavailable) return
    let disposed = false
    let markersDisposable: Monaco.IDisposable | null = null
    let contentDisposable: Monaco.IDisposable | null = null
    let completionDisposable: Monaco.IDisposable | null = null
    let validation: number | undefined

    const initialize = async () => {
      try {
        const [monaco, { createAutomationYamlCompletionProvider }, { validateAutomationYamlModel }] = await Promise.all(
          [
            loadMonaco(),
            import('./language/automation-yaml-completions'),
            import('./language/automation-yaml-validation')
          ]
        )
        if (disposed || !containerRef.current) return
        monacoRef.current = monaco
        if (!monaco.languages.getLanguages().some(language => language.id === 'yaml')) {
          monaco.languages.register({ id: 'yaml', extensions: ['.yaml', '.yml'], aliases: ['YAML', 'yaml'] })
        }
        monaco.languages.setLanguageConfiguration('yaml', {
          comments: { lineComment: '#' },
          brackets: [
            ['{', '}'],
            ['[', ']']
          ],
          autoClosingPairs: [
            { open: '{', close: '}' },
            { open: '[', close: ']' },
            { open: '"', close: '"' },
            { open: "'", close: "'" }
          ],
          surroundingPairs: [
            { open: '{', close: '}' },
            { open: '[', close: ']' },
            { open: '"', close: '"' },
            { open: "'", close: "'" }
          ],
          onEnterRules: [
            {
              beforeText: /^.*:\s*(?:#.*)?$/,
              action: { indentAction: monaco.languages.IndentAction.Indent }
            }
          ]
        })

        const uri = monaco.Uri.parse(modelUri)
        const existingModel = monaco.editor.getModel(uri)
        const currentValue = valueRef.current
        const model = existingModel ?? monaco.editor.createModel(currentValue, 'yaml', uri)
        if (existingModel && existingModel.getValue() !== currentValue) existingModel.setValue(currentValue)
        modelRef.current = model
        const sync = createEditorTextSync(model.getValue())
        syncRef.current = sync
        const validateModel = () => {
          monaco.editor.setModelMarkers(
            model,
            automationYamlMarkerOwner,
            validateAutomationYamlModel({
              monaco,
              model,
              commands: resolvedCommands,
              schema: resolvedSchema,
              t,
              typeName: type => typeName('name', { type: machineTypeWord(type) })
            })
          )
        }
        editorRef.current = monaco.editor.create(containerRef.current, {
          model,
          automaticLayout: true,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          fontFamily: codeEditorFontFamily,
          fontSize: yamlMetrics.fontSize,
          lineHeight: yamlMetrics.lineHeight,
          padding: { top: yamlMetrics.paddingTop },
          ariaLabel,
          tabSize: 2,
          wordWrap: 'on',
          wordBasedSuggestions: 'off',
          theme: themeRef.current
        })
        completionDisposable = monaco.languages.registerCompletionItemProvider(
          'yaml',
          createAutomationYamlCompletionProvider({
            monaco,
            commands: localizedCommands,
            schema: resolvedSchema,
            t
          })
        )
        contentDisposable = model.onDidChangeContent(() => {
          const nextValue = model.getValue()
          if (sync.edited(nextValue)) onChangeRef.current(nextValue)
          // A check of a long workflow takes longer than the time between two keys.
          window.clearTimeout(validation)
          validation = window.setTimeout(validateModel, 150)
        })
        markersDisposable = monaco.editor.onDidChangeMarkers(uris => {
          if (!uris.some(item => item.toString() === model.uri.toString())) return
          const markers = monaco.editor.getModelMarkers({ resource: model.uri })
          const errors = markers.filter(marker => marker.severity === monaco.MarkerSeverity.Error)
          onValidationChangeRef.current?.(
            errors.length === 0,
            errors.map(marker => marker.message)
          )
        })
        validateModel()
        window.setTimeout(() => {
          if (disposed) return
          const markers = monaco.editor.getModelMarkers({ resource: model.uri })
          const errors = markers.filter(marker => marker.severity === monaco.MarkerSeverity.Error)
          onValidationChangeRef.current?.(
            errors.length === 0,
            errors.map(marker => marker.message)
          )
        }, 0)
        setStatus('ready')
      } catch {
        if (!disposed) setStatus('unavailable')
      }
    }

    void initialize()

    return () => {
      disposed = true
      window.clearTimeout(validation)
      try {
        contentDisposable?.dispose()
        markersDisposable?.dispose()
        completionDisposable?.dispose()
        if (modelRef.current) monacoRef.current?.editor.setModelMarkers(modelRef.current, automationYamlMarkerOwner, [])
        editorRef.current?.dispose()
      } catch {
        // Monaco can reject pending worker requests during unmount; disposal is still complete.
      }
      editorRef.current = null
      modelRef.current = null
      syncRef.current = null
      monacoRef.current = null
    }
  }, [ariaLabel, localizedCommands, modelUri, resolvedCommands, resolvedSchema, t, typeName, unavailable])

  useEffect(() => {
    if (syncRef.current?.received(value)) modelRef.current?.setValue(value)
  }, [value])

  return (
    <CodeEditorSurface
      value={value}
      label={ariaLabel}
      status={status}
      hostRef={containerRef}
      onChange={onChange}
      metrics={yamlMetrics}
      className={cn('h-full min-h-[28rem] w-full resize-y', className)}
    />
  )
}
