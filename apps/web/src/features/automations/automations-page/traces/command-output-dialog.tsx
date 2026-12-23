import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { CodeViewer } from '@/shared/ui/code-viewer'
import type { AutomationStepResult } from '@/shared/contracts/automation'

const textOf = (value: unknown) => (typeof value === 'string' ? value : '')

/** What a command in a container printed, as the run saved it. */
export const CommandOutputDialog = ({ step }: { step: AutomationStepResult }) => {
  const t = useTranslations('automationRuns.steps.commandOutput')
  const [open, setOpen] = useState(false)
  const { exitCode, stdout, stderr, outputTruncated, outputIsText } = step.output ?? {}
  // A command that did not start, or did not end in time, has nothing to show.
  if (typeof exitCode !== 'number') return null
  const streams = [
    { title: t('stdout'), text: textOf(stdout) },
    { title: t('stderr'), text: textOf(stderr) }
  ].filter(({ text }) => text)
  const notes = [
    ...(outputIsText === false ? [t('notText')] : []),
    ...(outputIsText !== false && !streams.length ? [t('empty')] : []),
    ...(outputTruncated === true ? [t('truncated')] : [])
  ]
  return (
    <>
      <Button
        variant='ghost'
        size='sm'
        className='-ms-3'
        aria-label={t('openFor', { step: step.stepId })}
        onClick={() => setOpen(true)}
      >
        {t('open')}
      </Button>
      <ResponsiveDialog
        open={open}
        onOpenChange={setOpen}
      >
        <ResponsiveDialogContent
          dialogClassName='sm:max-w-4xl'
          drawerClassName='max-h-[92dvh]'
        >
          <div className='grid min-h-0 gap-5 overflow-y-auto max-lg:px-4 max-lg:pb-4'>
            <div className='grid gap-1 pe-8'>
              <ResponsiveDialogTitle>{t('title')}</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>{t('exitCode', { code: String(exitCode) })}</ResponsiveDialogDescription>
            </div>
            {notes.map(note => (
              <p
                key={note}
                className='text-sm text-foreground-muted'
              >
                {note}
              </p>
            ))}
            {streams.map(({ title, text }) => (
              <CodeViewer
                key={title}
                title={title}
                headingLevel={3}
                formatLabel={t('format')}
                output={text}
              />
            ))}
          </div>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  )
}
