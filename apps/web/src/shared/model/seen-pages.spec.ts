import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { forgetEverythingShown, forgetSeen } from './seen-pages'

const filled = () => {
  const client = new QueryClient()
  client.setQueryData(['seen', 'images', ''], ['image'])
  client.setQueryData(['seen', 'networks', ''], ['network'])
  client.setQueryData(['virtual-machines', 'templates'], ['template'])
  return client
}

it('forgets one kind of page', () => {
  const client = filled()
  forgetSeen(client, 'images')
  expect(client.getQueryData(['seen', 'images', ''])).toBeUndefined()
  expect(client.getQueryData(['seen', 'networks', ''])).toEqual(['network'])
})

it('forgets every list that a page could draw before its own read, and keeps what is in use', () => {
  const client = filled()
  client.setQueryData(['alerts'], 2)
  const stop = new QueryObserver(client, { queryKey: ['alerts'], enabled: false }).subscribe(() => undefined)
  forgetEverythingShown(client)
  expect(client.getQueryData(['seen', 'networks', ''])).toBeUndefined()
  expect(client.getQueryData(['virtual-machines', 'templates'])).toBeUndefined()
  expect(client.getQueryData(['alerts'])).toBe(2)
  stop()
})
