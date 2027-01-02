'use client'

import { CopyButton } from '@/components/ui/copy-button'
import { Section } from '@/components/ui/section'
import { XmlEditor } from '@/shared/ui/xml-editor'

/** Read-only XML in Monaco with syntax highlighting and a copy action; follows the theme's light or dark scheme. */
export const XmlViewer = ({
  output,
  title,
  formatLabel,
  className,
  fill = false
}: {
  output: string
  title: string
  formatLabel: string
  className?: string
  fill?: boolean
}) => (
  <Section
    surface='plain'
    title={title}
    titleClassName='max-sm:flex-col max-sm:gap-3'
    className={className}
    contentClassName={fill ? 'lg:flex-1 lg:min-h-0' : undefined}
    actions={<CopyButton value={output} />}
  >
    <XmlEditor
      value={output}
      label={title}
      editorLabel={`${title} ${formatLabel}`}
      className={fill ? 'lg:h-auto lg:flex-1 lg:min-h-0' : undefined}
    />
  </Section>
)
