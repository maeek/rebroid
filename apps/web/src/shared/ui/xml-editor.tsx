'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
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
import styles from './xml-editor.module.css'
import { xmlSyntaxIssue } from './xml-syntax'
import type * as Monaco from 'monaco-editor'

const xmlMetrics: CodeEditorMetrics = { fontSize: 13, lineHeight: 22, paddingTop: 12 }

/** The default height of an XML editor. */
const xmlEditorHeight = 'h-[clamp(18rem,60dvh,40rem)]'

/**
 * XML in Monaco with syntax highlighting; follows the light, dark and OLED themes. Read-only unless `onChange` is
 * given, which receives each edit. The value is controlled: a value that differs from the text replaces it.
 */
export const XmlEditor = ({
  value,
  label,
  editorLabel = label,
  onChange,
  onCursorOffsetChange,
  highlight,
  className
}: {
  value: string
  /** Names the editor for assistive technology. */
  label: string
  /** Names the text area inside the editor, when it differs from the group's name. */
  editorLabel?: string
  onChange?: (value: string) => void
  onCursorOffsetChange?: (offset: number) => void
  /** Source offsets in the current value; request changes only when the user asks to jump. */
  highlight?: { ranges: readonly { start: number; end: number }[]; request?: number }
  className?: string
}) => {
  const editorId = useId()
  const t = useTranslations('sharedUi.codeEditor')
  const { resolvedTheme } = useTheme()
  const hostRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null)
  const modelRef = useRef<Monaco.editor.ITextModel | null>(null)
  const monacoRef = useRef<typeof Monaco | null>(null)
  const highlightRef = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null)
  const lastReveal = useRef<number | null>(null)
  const valueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  const onCursorRef = useRef(onCursorOffsetChange)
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
    onCursorRef.current = onCursorOffsetChange
  }, [monacoTheme, value, onChange, onCursorOffsetChange])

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
          folding: true,
          showFoldingControls: 'mouseover',
          renderValidationDecorations: 'on',
          quickSuggestions: false,
          matchBrackets: 'near',
          theme: themeRef.current
        })
        highlightRef.current = editorRef.current.createDecorationsCollection()
        editorRef.current.onDidChangeCursorPosition(event => {
          if (event.reason === monaco.editor.CursorChangeReason.Explicit)
            onCursorRef.current?.(model.getOffsetAt(event.position))
        })
        editorRef.current.onMouseDown(event => {
          if (event.target.position) onCursorRef.current?.(model.getOffsetAt(event.target.position))
        })
        setStatus('ready')
      } catch {
        if (!disposed) setStatus('unavailable')
      }
    }

    void initialize()

    return () => {
      disposed = true
      highlightRef.current?.clear()
      highlightRef.current = null
      lastReveal.current = null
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
    const model = modelRef.current
    const editor = editorRef.current
    const monaco = monacoRef.current
    const decorations = highlightRef.current
    if (!model || !editor || !monaco || !decorations || status !== 'ready') return
    if (highlight?.request === undefined) lastReveal.current = null
    if (!highlight?.ranges.length || model.getValue() !== value) {
      decorations.clear()
      return
    }
    const ranges = highlight.ranges.map(({ start, end }) => {
      const first = model.getPositionAt(start)
      const last = model.getPositionAt(end)
      return {
        range: {
          startLineNumber: first.lineNumber,
          startColumn: first.column,
          endLineNumber: last.lineNumber,
          endColumn: last.column
        },
        options: {
          className: styles.highlight,
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges
        }
      }
    })
    decorations.set(ranges)
    if (highlight.request !== undefined && lastReveal.current !== highlight.request) {
      lastReveal.current = highlight.request
      const position = model.getPositionAt(highlight.ranges[0].start)
      const version = model.getVersionId()
      const reveal = () => {
        if (
          editorRef.current === editor &&
          lastReveal.current === highlight.request &&
          model.getVersionId() === version
        )
          editor.revealPositionNearTop(position)
      }
      // Reopen folded ancestors of the chosen device without moving the caret.
      const unfold = editor.getAction('editor.unfold')
      if (unfold) {
        void unfold
          .run({ direction: 'up', levels: Number.MAX_SAFE_INTEGER, selectionLines: [position.lineNumber - 1] })
          .then(reveal, reveal)
      } else {
        reveal()
      }
    }
  }, [highlight, status, value])

  useEffect(() => {
    const model = modelRef.current
    const monaco = monacoRef.current
    if (!model || !monaco || status !== 'ready') return
    const owner = 'rebroid-xml-syntax'
    if (readOnly) {
      monaco.editor.setModelMarkers(model, owner, [])
      return
    }
    const timer = window.setTimeout(() => {
      const issue = xmlSyntaxIssue(model.getValue())
      if (!issue) {
        monaco.editor.setModelMarkers(model, owner, [])
        return
      }
      const line = Math.max(1, Math.min(model.getLineCount(), issue.line))
      const maxColumn = model.getLineMaxColumn(line)
      const column = Math.max(1, Math.min(Math.max(1, maxColumn - 1), issue.column))
      monaco.editor.setModelMarkers(model, owner, [
        {
          severity: monaco.MarkerSeverity.Error,
          message: t(issue.kind === 'declaration' ? 'xmlDeclaration' : 'xmlSyntax'),
          startLineNumber: line,
          endLineNumber: line,
          startColumn: column,
          endColumn: Math.min(maxColumn, column + 1)
        }
      ])
    }, 350)
    return () => window.clearTimeout(timer)
  }, [value, status, readOnly, t])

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
      onCursorOffsetChange={onCursorOffsetChange}
      readOnly={readOnly}
      metrics={xmlMetrics}
      className={cn(xmlEditorHeight, controlSurfaceClassName, className)}
    />
  )
}
