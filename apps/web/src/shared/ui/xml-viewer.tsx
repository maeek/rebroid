'use client'

import { CopyButton } from '@/components/ui/copy-button'
import { Section } from '@/components/ui/section'
import { XmlEditor } from '@/shared/ui/xml-editor'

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
}) => (
  <Section
    surface='plain'
    title={title}
    titleClassName='max-sm:flex-col max-sm:gap-3'
    className={className}
    actions={<CopyButton value={output} />}
  >
    <XmlEditor
      value={output}
      label={title}
      editorLabel={`${title} ${formatLabel}`}
    />
  </Section>
)
