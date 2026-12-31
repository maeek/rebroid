'use client'

import { useCallback, useLayoutEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useSearchParams } from 'next/navigation'
import { useValueChange } from '@/hooks/use-value-change'
import { dataGridAllFilterValue } from './data-grid-filter-select'
import { atDetails, atDetailsList, detailsMark } from './use-grid-details'

type AddressValues = Readonly<Record<string, string>>

/** Puts these parameters into the address, without a request and without a step for Back. An empty one leaves it. */
const writeAddress = (values: AddressValues) => {
  const url = new URL(window.location.href)
  for (const [name, value] of Object.entries(values)) {
    if (value) url.searchParams.set(name, value)
    else url.searchParams.delete(name)
  }
  if (url.href === window.location.href) return
  // Next.js takes over the new address only from a state without its own marks, so the current one is not passed on.
  window.history.replaceState(detailsMark(), '', url)
}

const readParams = (names: readonly string[], query: string | undefined): AddressValues => {
  const params = new URLSearchParams(query)
  return Object.fromEntries(names.map(name => [name, params.get(name) ?? '']))
}

const sameValues = (one: AddressValues, other: AddressValues) =>
  Object.keys(one).every(name => one[name] === other[name])

/**
 * Values of a list that the address keeps, by name and empty while they are off. The list has them itself, so that it answers at once: Next.js gives a new
 * address back only when a refresh that is under way has ended.
 *
 * `local` leaves the address alone. Define `names` outside of the component.
 */
export const useAddressValues = (names: readonly string[], { local = false }: { local?: boolean } = {}) => {
  // Missing outside of a page, as in the specs of a list alone.
  const query = useSearchParams()?.toString()
  const [state, setState] = useState(() => ({ values: readParams(names, local ? undefined : query), changed: false }))
  const setValues = useCallback(
    (changes: AddressValues) => setState(current => ({ values: { ...current.values, ...changes }, changed: true })),
    []
  )
  // After the list has changed, and not with it: together, both would wait for that refresh. It also comes before the
  // address is read below, which would otherwise undo a choice of the same moment.
  const [writing, startWriting] = useTransition()
  useLayoutEffect(() => {
    if (state.changed && !local) startWriting(() => writeAddress(state.values))
  }, [local, state])
  const seen = useRef({ query, writing, details: false })
  // Back, or a link to this page. The address itself is asked, which may be ahead of what Next.js gives back. The end of
  // a write counts too: a link that was followed meanwhile can leave the query as it was before.
  useLayoutEffect(() => {
    const before = seen.current
    if (local || (before.query === query && before.writing === writing)) return
    seen.current = { query, writing, details: atDetails() }
    if (writing) return
    const values = readParams(names, window.location.search)
    if (sameValues(values, state.values)) return
    // Closing the details of a row does not take back what was chosen while they were open.
    if (before.details && atDetailsList()) setState({ values: state.values, changed: true })
    else setState({ values, changed: false })
  }, [local, names, query, state, writing])
  return [state.values, setValues] as const
}

/** The values each filter knows, or null where only the rows tell, such as the id of a host or a tag. */
type FilterChoices = Readonly<Record<string, readonly string[] | null>>
type AddressFilters<TChoices extends FilterChoices> = {
  [Name in keyof TChoices]: TChoices[Name] extends readonly (infer Value)[]
    ? Value | typeof dataGridAllFilterValue
    : string
}

/**
 * The filters of a list whose rows are all in the browser. The address names them, so a reload, Back and a shared link
 * keep them. A value that the filter does not know counts as `all`. Only the main list of a page has its filters
 * there: `local` is for the same list in a dialog or as the second one of a page.
 *
 * Define `choices` outside of the component.
 */
export const useAddressFilters = <const TChoices extends FilterChoices>(
  choices: TChoices,
  options?: { local?: boolean }
) => {
  const names = useMemo(() => Object.keys(choices), [choices])
  const [values, setValues] = useAddressValues(names, options)
  const filters = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(choices).map(([name, known]) => {
          const value = values[name]
          return [name, value && (known === null || known.includes(value)) ? value : dataGridAllFilterValue]
        })
      ) as AddressFilters<TChoices>,
    [choices, values]
  )
  const setFilters = useCallback(
    (changes: { [Name in keyof TChoices]?: string }) =>
      setValues(
        Object.fromEntries(
          Object.entries<string | undefined>(changes).map(([name, value]) => [
            name,
            value === undefined || value === dataGridAllFilterValue ? '' : value
          ])
        )
      ),
    [setValues]
  )
  const resetFilters = useCallback(
    () => setValues(Object.fromEntries(names.map(name => [name, '']))),
    [names, setValues]
  )
  return { filters, setFilters, resetFilters }
}

const textName = ['q']

/** The text that a list is searched for, in the address next to its filters. It applies once it is submitted. */
export const useAddressText = (options?: { local?: boolean }) => {
  const [{ q: applied }, setValues] = useAddressValues(textName, options)
  const [value, setValue] = useState(applied)
  const [submitted, setSubmitted] = useState(applied)
  useValueChange([applied], () => {
    // The person may have typed on since they submitted this. Only a text from elsewhere, such as Back, is shown.
    if (applied === submitted) return
    setSubmitted(applied)
    setValue(applied)
  })
  const submit = (next: string) => {
    const text = next.trim() ? next : ''
    setSubmitted(text)
    setValues({ q: text })
  }
  const clearText = () => {
    setValue('')
    submit('')
  }
  return { search: { value, applied, onChange: setValue, onSubmit: submit }, clearText }
}
