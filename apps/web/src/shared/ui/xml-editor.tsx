'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useTheme } from 'next-themes'
import { controlSurfaceClassName } from '@/components/ui/surface'
import { registerMonacoWorkers } from '@/lib/monaco/register-monaco-workers'
import { cn } from '@/lib/utils'
import {
  codeEditorFontFamily,
  CodeEditorSurface,
  type CodeEditorMetrics,
  type CodeEditorStatus
} from '@/shared/ui/code-editor-surface'
import type * as Monaco from 'monaco-editor'

const xmlMetrics: CodeEditorMetrics = { fontSize: 13, lineHeight: 22, paddingTop: 12 }

/** The default height of an XML editor. */
export const xmlEditorHeight = 'h-[clamp(18rem,60dvh,40rem)]'

/**
 * XML in Monaco with syntax highlighting; follows the light, dark and OLED themes. Read-only unless `onChange` is
 * given, which receives each edit. The value is controlled: a value that differs from the text replaces it.
 */
export const XmlEditor = ({
  value,
  label,
  editorLabel = label,
  onChange,
  className
}: {
  value: string
  /** Names the editor for assistive technology. */
  label: string
  /** Names the text area inside the editor, when it differs from the group's name. */
  editorLabel?: string
  onChange?: (value: string) => void
  className?: string
}) => {
  const editorId = useId()
  const { resolvedTheme } = useTheme()
  const hostRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null)
  const modelRef = useRef<Monaco.editor.ITextModel | null>(null)
  const monacoRef = useRef<typeof Monaco | null>(null)
  const valueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  const [status, setStatus] = useState<CodeEditorStatus>('loading')
  const readOnly = onChange === undefined
  const monacoTheme = resolvedTheme === 'light' ? 'rebroid-xml-light' : 'rebroid-xml-dark'
  const themeRef = useRef(monacoTheme)
  const labelRef = useRef(editorLabel)
  const readOnlyRef = useRef(readOnly)

  useEffect(() => {
    themeRef.current = monacoTheme
    valueRef.current = value
    onChangeRef.current = onChange
  }, [monacoTheme, value, onChange])

  useEffect(() => {
    if (!hostRef.current || editorRef.current) return
    let disposed = false

    const initialize = async () => {
      try {
        registerMonacoWorkers()
        const monaco = await import('monaco-editor')
        if (disposed || !hostRef.current) return
        monacoRef.current = monaco
        for (const base of ['vs', 'vs-dark'] as const) {
          monaco.editor.defineTheme(base === 'vs' ? 'rebroid-xml-light' : 'rebroid-xml-dark', {
            base,
            inherit: true,
            rules: [],
            colors: {
              'editor.background': '#00000000',
              'editorGutter.background': '#00000000',
              'editor.lineHighlightBorder': '#00000000'
            }
          })
        }
        const uri = monaco.Uri.parse(`inmemory://rebroid/${encodeURIComponent(editorId)}/machine.xml`)
        const model = monaco.editor.getModel(uri) ?? monaco.editor.createModel(valueRef.current, 'xml', uri)
        if (model.getValue() !== valueRef.current) model.setValue(valueRef.current)
        modelRef.current = model
        model.onDidChangeContent(() => {
          const next = model.getValue()
          if (next !== valueRef.current) onChangeRef.current?.(next)
        })
        editorRef.current = monaco.editor.create(hostRef.current, {
          model,
          readOnly: readOnlyRef.current,
          automaticLayout: true,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          // The sticky header lines would draw over the text on the transparent background.
          stickyScroll: { enabled: false },
          fontFamily: codeEditorFontFamily,
          fontSize: xmlMetrics.fontSize,
          lineHeight: xmlMetrics.lineHeight,
          padding: { top: xmlMetrics.paddingTop, bottom: 12 },
          ariaLabel: labelRef.current,
          wordWrap: 'on',
          renderLineHighlight: 'none',
          theme: themeRef.current
        })
        setStatus('ready')
      } catch {
        if (!disposed) setStatus('unavailable')
      }
    }

    void initialize()

    return () => {
      disposed = true
      editorRef.current?.dispose()
      editorRef.current = null
      modelRef.current?.dispose()
      modelRef.current = null
      monacoRef.current = null
    }
  }, [editorId])

  useEffect(() => {
    const model = modelRef.current
    if (model && model.getValue() !== value) model.setValue(value)
  }, [value])

  useEffect(() => {
    readOnlyRef.current = readOnly
    editorRef.current?.updateOptions({ readOnly })
  }, [readOnly])

  useEffect(() => {
    monacoRef.current?.editor.setTheme(monacoTheme)
  }, [monacoTheme])

  return (
    <CodeEditorSurface
      value={value}
      label={label}
      status={status}
      hostRef={hostRef}
      onChange={next => onChange?.(next)}
      readOnly={readOnly}
      metrics={xmlMetrics}
      className={cn(xmlEditorHeight, controlSurfaceClassName, className)}
    />
  )
}
