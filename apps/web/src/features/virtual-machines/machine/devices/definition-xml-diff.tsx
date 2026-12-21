'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useTheme } from 'next-themes'
import { registerMonacoWorkers } from '@/lib/monaco/register-monaco-workers'
import { cn } from '@/lib/utils'
import { codeEditorFontFamily } from '@/shared/ui/code-editor-surface'
import type * as Monaco from 'monaco-editor'

/** A read-only inline comparison with unchanged regions folded and expandable by the reader. */
export const DefinitionXmlDiff = ({ before, after }: { before: string; after: string }) => {
  const t = useTranslations('virtualMachines.machine.devices.review')
  const { resolvedTheme } = useTheme()
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<Monaco.editor.IStandaloneDiffEditor | null>(null)
  const monacoRef = useRef<typeof Monaco | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading')
  const theme = resolvedTheme === 'light' ? 'rebroid-xml-light' : 'rebroid-xml-dark'
  const themeRef = useRef(theme)

  useEffect(() => {
    themeRef.current = theme
    monacoRef.current?.editor.setTheme(theme)
  }, [theme])

  useEffect(() => {
    let disposed = false
    const initialize = async () => {
      try {
        registerMonacoWorkers()
        const monaco = await import('monaco-editor')
        if (disposed || !host.current) return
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
        const original = monaco.editor.createModel(before, 'xml')
        const modified = monaco.editor.createModel(after, 'xml')
        try {
          editor.current = monaco.editor.createDiffEditor(host.current, {
            readOnly: true,
            originalEditable: false,
            automaticLayout: true,
            renderSideBySide: false,
            renderIndicators: true,
            renderMarginRevertIcon: false,
            hideUnchangedRegions: { enabled: true, contextLineCount: 2, minimumLineCount: 3, revealLineCount: 10 },
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            stickyScroll: { enabled: false },
            renderLineHighlight: 'none',
            fontFamily: codeEditorFontFamily,
            fontSize: 13,
            lineHeight: 22,
            wordWrap: 'on',
            theme: themeRef.current,
            originalAriaLabel: t('before'),
            modifiedAriaLabel: t('after')
          })
          editor.current.setModel({ original, modified })
          setStatus('ready')
        } catch (error) {
          original.dispose()
          modified.dispose()
          throw error
        }
      } catch {
        if (!disposed) setStatus('unavailable')
      }
    }
    void initialize()
    return () => {
      disposed = true
      const model = editor.current?.getModel()
      editor.current?.dispose()
      model?.original.dispose()
      model?.modified.dispose()
      editor.current = null
      monacoRef.current = null
    }
  }, [before, after, t])

  return (
    <div className='relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-control border border-surface-border bg-control'>
      <div
        ref={host}
        className={cn('min-h-0 flex-1', status === 'unavailable' && 'hidden', status === 'loading' && 'invisible')}
        inert={status !== 'ready'}
      />
      {status === 'loading' ? (
        <div
          role='status'
          className='absolute inset-0 grid place-items-center text-sm text-foreground-muted'
        >
          {t('loading')}
        </div>
      ) : null}
      {status === 'unavailable' ? (
        <div className='grid min-h-0 gap-3 overflow-y-auto p-3 text-xs'>
          <p className='text-foreground-muted'>{t('diffUnavailable')}</p>
          <details>
            <summary className='cursor-pointer font-medium'>{t('before')}</summary>
            <pre className='overflow-auto whitespace-pre-wrap break-all p-2 text-danger'>{before}</pre>
          </details>
          <details open>
            <summary className='cursor-pointer font-medium'>{t('after')}</summary>
            <pre className='overflow-auto whitespace-pre-wrap break-all p-2 text-primary'>{after}</pre>
          </details>
        </div>
      ) : null}
    </div>
  )
}
