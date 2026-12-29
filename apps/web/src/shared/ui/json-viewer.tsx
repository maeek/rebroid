'use client'

import type { ReactNode } from 'react'
import { editorSectionClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { CodeViewer } from '@/shared/ui/code-viewer'

const JsonTokens = ({ output }: { output: string }) => (
  <>
    {output
      .split(/("(?:[^"\\]|\\.)*"\s*:|"(?:[^"\\]|\\.)*"|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g)
      .map((token, index) => {
        let color = 'text-foreground-muted'
        if (token.startsWith('"')) color = token.trimEnd().endsWith(':') ? 'text-primary' : 'text-foreground'
        else if (/^(true|false|null)$/.test(token)) color = 'text-warning'
        else if (/^-?\d/.test(token)) color = 'text-info'
        return (
          <span
            key={index}
            className={color}
          >
            {token}
          </span>
        )
      })}
  </>
)

export const JsonViewer = ({
  value,
  copyValue = value,
  title = 'JSON',
  description,
  actions,
  className,
  fullHeight,
  loading = false
}: {
  value: unknown
  /** Copied instead of what shows, when some of it is covered. */
  copyValue?: unknown
  title?: string
  description?: ReactNode
  actions?: ReactNode
  className?: string
  /** Shows the whole document instead of a box that scrolls. */
  fullHeight?: boolean
  loading?: boolean
}) => {
  const output = JSON.stringify(value, null, 2) ?? 'null'

  return (
    <CodeViewer
      title={title}
      formatLabel='JSON'
      output={output}
      copyOutput={copyValue === value ? output : JSON.stringify(copyValue, null, 2)}
      description={description}
      actions={actions}
      fullHeight={fullHeight}
      loading={loading}
      className={cn(editorSectionClassName, className)}
    >
      <JsonTokens output={output} />
    </CodeViewer>
  )
}
