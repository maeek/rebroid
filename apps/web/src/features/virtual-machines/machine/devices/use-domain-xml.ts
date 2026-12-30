import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { isChangeTooLarge } from './definition-draft'
import { domainXmlOutline, domainXmlSectionAt } from './domain-xml-outline'
import { previewDefinition, type DefinitionPreview } from './preview-definition'
import { xmlWellFormed } from './xml-well-formed'
import type { VirtualMachineDefinition } from '@/shared/contracts/virtual-machines'

type Outline = ReturnType<typeof domainXmlOutline>
/** `reveal` scrolls the editor to the section, as opposed to following the cursor in it. */
type Selection = { id: string | null; request: number; reveal: boolean }

const problemOf = (text: string, expectedRevision: string): 'xml_too_large' | 'xml_invalid' | null => {
  if (isChangeTooLarge({ expectedRevision, devices: [], domainXml: text })) return 'xml_too_large'
  return xmlWellFormed(text) ? null : 'xml_invalid'
}

/** Keeps the selected row of the list in view while the cursor moves through the XML. */
const useFollowedRow = (selection: Selection | null) => {
  const list = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!selection?.id || selection.reveal) return
    const sidebar = list.current
    const item = sidebar?.querySelector('[aria-current="true"]')
    if (!sidebar || !item) return
    const bounds = sidebar.getBoundingClientRect()
    const row = item.getBoundingClientRect()
    if (row.top < bounds.top) sidebar.scrollTop += row.top - bounds.top
    else if (row.bottom > bounds.bottom) sidebar.scrollTop += row.bottom - bounds.bottom
  }, [selection])
  return list
}

/**
 * The hardware editor's view of the whole domain XML: its text, the section that is selected in it, and the definition
 * that an edited text left behind, which the hardware view goes on from.
 */
export const useDomainXml = ({
  hostId,
  uuid,
  saved,
  opensFirst
}: {
  hostId: string
  uuid: string
  saved: VirtualMachineDefinition
  /** Whether the editor starts in this view, once the host has written the XML. */
  opensFirst: boolean
}) => {
  const [base, setBase] = useState<DefinitionPreview | null>(null)
  const [shown, setShown] = useState(false)
  const [text, setText] = useState('')
  const [baseline, setBaseline] = useState('')
  const [selection, setSelection] = useState<Selection | null>(null)
  const edited = shown && text !== baseline
  const outline = useMemo(() => (shown ? domainXmlOutline(text) : null), [shown, text])
  const [lastOutline, setLastOutline] = useState<Outline>(null)
  if (outline && outline !== lastOutline) setLastOutline(outline)
  const listRef = useFollowedRow(shown ? selection : null)

  const initial = useQuery({
    queryKey: ['virtual-machines', 'domain-xml-preview', hostId, uuid, saved.revision],
    enabled: opensFirst,
    retry: false,
    queryFn: () => previewDefinition(hostId, uuid, { expectedRevision: saved.revision, devices: [] })
  })
  const [initialLoaded, setInitialLoaded] = useState(false)
  if (!initialLoaded && initial.data?.ok) {
    setInitialLoaded(true)
    setText(initial.data.data.xml)
    setBaseline(initial.data.data.xml)
    setShown(true)
  }

  const ranges = selection?.id ? outline?.ranges.get(selection.id) : undefined
  return {
    /** The scrolling list of sections. */
    listRef,
    shown,
    text,
    baseline,
    edited,
    /** The definition of an edited text, once it was turned back into hardware. */
    base,
    problem: edited ? problemOf(text, saved.revision) : null,
    outline,
    /** The last outline that could be read, for the list while the text is not well formed. */
    shownOutline: outline ?? lastOutline,
    selectedId: selection?.id ?? null,
    /** Where the selected section is in the text. */
    highlight: ranges && { ranges, request: selection?.reveal ? selection.request : undefined },
    setText,
    select: (id: string) => setSelection(previous => ({ id, request: (previous?.request ?? 0) + 1, reveal: true })),
    selectAtCursor: (offset: number) => {
      if (!outline) return
      const id = domainXmlSectionAt(outline, offset)
      setSelection(previous =>
        previous?.id === id && !previous.reveal ? previous : { id, request: previous?.request ?? 0, reveal: false }
      )
    },
    open: ({ xml }: DefinitionPreview) => {
      setText(xml)
      setBaseline(xml)
      setSelection(null)
      setLastOutline(null)
      setShown(true)
    },
    /** Goes back to the hardware, with what an edited text means for it. */
    close: (result?: DefinitionPreview) => {
      if (result) setBase(result)
      setShown(false)
    },
    reset: () => {
      setBase(null)
      setShown(false)
      setText('')
      setBaseline('')
    }
  }
}

export type DomainXml = ReturnType<typeof useDomainXml>
