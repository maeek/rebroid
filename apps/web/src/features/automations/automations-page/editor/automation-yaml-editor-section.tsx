'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { cn } from '@/lib/utils'
import { AutomationMonacoYamlEditor } from './monaco-yaml/automation-monaco-yaml-editor'
import type { AutomationCommand } from '@/shared/contracts/automation'

export function AutomationYamlEditorSection({
  yaml,
  commands,
  onYamlChange,
  error = null,
  errorFocusRequest = 0,
  pending = false,
  onRetryValidation,
  className
}: {
  yaml: string
  commands: AutomationCommand[]
  onYamlChange: (yaml: string) => void
  error?: string | null
  errorFocusRequest?: number
  pending?: boolean
  onRetryValidation?: () => void
  className?: string
}) {
  const t = useTranslations('automationEditor.yaml')
  const errorRef = useRef<HTMLDivElement>(null)
  const displayedFocusRequest = useRef(errorFocusRequest)
  useEffect(() => {
    if (!error || displayedFocusRequest.current === errorFocusRequest) return
    displayedFocusRequest.current = errorFocusRequest
    errorRef.current?.focus()
  }, [error, errorFocusRequest])

  return (
    <section
      aria-label={t('regionLabel')}
      className={cn(
        'grid min-h-0 min-w-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 has-[>footer]:grid-rows-[minmax(0,1fr)_auto]',
        className
      )}
    >
      <div className='relative min-h-0 min-w-0'>
        <AutomationMonacoYamlEditor
          value={yaml}
          commands={commands}
          className='min-h-0 resize-none rounded-none! border-0 bg-background [&_.margin]:bg-background [&_.monaco-editor]:bg-background [&_.monaco-editor-background]:bg-background'
          onChange={onYamlChange}
        />
      </div>
      {pending || error ? (
        <footer className='grid gap-2'>
          {pending && (
            <p
              className='text-sm text-foreground-muted'
              role='status'
            >
              {t('checking')}
            </p>
          )}
          {error && (
            <div
              ref={errorRef}
              tabIndex={-1}
              className='rounded-panel focus-visible:ring-2 focus-visible:ring-ring'
            >
              <Notice
                tone='danger'
                className='max-h-32 overflow-y-auto transform-gpu'
              >
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <span>{error}</span>
                  {onRetryValidation ? (
                    <Button
                      type='button'
                      size='sm'
                      variant='ghost'
                      onClick={onRetryValidation}
                    >
                      {t('retryValidation')}
                    </Button>
                  ) : null}
                </div>
              </Notice>
            </div>
          )}
        </footer>
      ) : null}
    </section>
  )
}
