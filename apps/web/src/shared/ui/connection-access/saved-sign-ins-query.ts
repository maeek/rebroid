import { queryOptions } from '@tanstack/react-query'
import { getBff, sendBff } from '@/lib/http/bff'
import type { SavedSignIn, SavedSignIns, SaveSignIn } from '@rebroid/core/contracts/saved-sign-ins'

const route = '/api/bff/saved-sign-ins'
const signInRoute = (id: string) => `${route}/${encodeURIComponent(id)}`

/** The account's own saved sign-ins, without what is secret in them. */
export const savedSignInsQuery = queryOptions({
  queryKey: ['saved-sign-ins'],
  queryFn: ({ signal }) => getBff<SavedSignIns>(route, signal),
  staleTime: 30_000,
  retry: false
})

/** Saves a new sign-in, or changes the one with the id. */
export const saveSignIn = (input: SaveSignIn, id?: string) =>
  id === undefined ? sendBff<SavedSignIn>(route, input) : sendBff<SavedSignIn>(signInRoute(id), input, 'PATCH')

export const deleteSignIn = (id: string) => sendBff<null>(signInRoute(id), {}, 'DELETE')
