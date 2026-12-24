import { expect, it } from 'vitest'
import { rankSearchGroups, rankSearchItems, type LocalSearchItem } from './search-context'

const item = (title: string, keywords?: string): LocalSearchItem => ({ key: title, title, detail: '', keywords })
const titles = (items: LocalSearchItem[]) => items.map(({ title }) => title)

it('ranks the exact name, then the start of a name, then the rest, and leaves out what does not match', () => {
  const items = [item('Lab', 'ubuntu'), item('My Ubuntu'), item('Ubuntu 24'), item('ubuntu'), item('Debian')]
  expect(titles(rankSearchItems(items, ' Ubuntu '))).toEqual(['ubuntu', 'Ubuntu 24', 'My Ubuntu', 'Lab'])
})

it('gives every group places of its own and ranks all groups together', () => {
  const pages = Array.from({ length: 9 }, (_, index) => item(`Host page ${index}`))
  const machines = [item('My host'), item('host')]
  expect(titles(rankSearchGroups([pages, machines], 'host', 2))).toEqual([
    'host',
    'Host page 0',
    'Host page 1',
    'My host'
  ])
})
