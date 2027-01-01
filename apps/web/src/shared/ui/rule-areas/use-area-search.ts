import { useState } from 'react'
import { useTranslations } from 'next-intl'
import type { PageAreaId } from './area-icons'
import type { AssistantArea } from '@/shared/model/settings/assistant-rules'

/** Which areas of a list are open, and which of their rules a search leaves. */
export const useAreaSearch = () => {
  const t = useTranslations('settingsAssistants')
  const [query, setQuery] = useState('')
  const [openAreas, setOpenAreas] = useState<ReadonlySet<PageAreaId>>(new Set())
  /** A search opens what it finds. Areas closed again stay closed until it changes. */
  const [closedInSearch, setClosedInSearch] = useState<ReadonlySet<PageAreaId>>(new Set())

  const searched = query.trim().toLowerCase()
  const matches = (...texts: string[]) => texts.some(text => text.toLowerCase().includes(searched))
  const areaMatches = (id: PageAreaId) => matches(t(`area.${id}.name`), t(`area.${id}.description`))

  return {
    query,
    setQuery: (value: string) => {
      setQuery(value)
      setClosedInSearch(new Set())
    },
    matches,
    areaMatches,
    shownRules: (area: AssistantArea) =>
      areaMatches(area.id) ? area.rules : area.rules.filter(({ id }) => matches(t(`rule.${id}`), id)),
    isOpen: (id: PageAreaId) => (searched ? !closedInSearch.has(id) : openAreas.has(id)),
    toggle: (id: PageAreaId) => {
      const change = searched ? setClosedInSearch : setOpenAreas
      change(current => {
        const next = new Set(current)
        if (!next.delete(id)) next.add(id)
        return next
      })
    }
  }
}
