'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useTheme } from 'next-themes'
import { CopyButton } from '@/components/ui/copy-button'
import { Section } from '@/components/ui/section'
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

const xmlHeight = 'h-[clamp(18rem,60dvh,40rem)]'

/** Read-only XML in Monaco with syntax highlighting and a copy action; follows the light, dark and OLED themes. */
export const XmlViewer = ({
  output,
  title,
  formatLabel,
  className
}: {
  output: string
  title: string
  formatLabel: string
  className?: string
}) => {
  const editorId = useId()
  const { resolvedTheme } = useTheme()
  const hostRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null)
  const modelRef = useRef<Monaco.editor.ITextModel | null>(null)
  const monacoRef = useRef<typeof Monaco | null>(null)
  const valueRef = useRef(output)
  const [status, setStatus] = useState<CodeEditorStatus>('loading')
  const monacoTheme = resolvedTheme === 'light' ? 'rebroid-xml-light' : 'rebroid-xml-dark'
  const themeRef = useRef(monacoTheme)
  const labelRef = useRef(`${title} ${formatLabel}`)

  useEffect(() => {
    themeRef.current = monacoTheme
    valueRef.current = output
  }, [monacoTheme, output])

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
        editorRef.current = monaco.editor.create(hostRef.current, {
          model,
          readOnly: true,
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
    if (model && model.getValue() !== output) model.setValue(output)
  }, [output])

  useEffect(() => {
    monacoRef.current?.editor.setTheme(monacoTheme)
  }, [monacoTheme])

  return (
    <Section
      surface='plain'
      title={title}
      titleClassName='max-sm:flex-col max-sm:gap-3'
      className={className}
      actions={<CopyButton value={output} />}
    >
      <CodeEditorSurface
        value={output}
        label={title}
        status={status}
        hostRef={hostRef}
        onChange={() => undefined}
        readOnly
        metrics={xmlMetrics}
        className={cn(xmlHeight, controlSurfaceClassName)}
      />
    </Section>
  )
}
