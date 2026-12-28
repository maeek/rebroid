import 'server-only'
import { runRouteHandler } from './route-handler'

/** A GET route about one virtual machine. `read` authorizes the account and checks both ids. */
export const machineRoute =
  <T>(read: (hostId: string, uuid: string) => Promise<T>) =>
  (_request: Request, context: { params: Promise<{ hostId: string; uuid: string }> }) =>
    runRouteHandler(async () => {
      const { hostId, uuid } = await context.params
      return read(hostId, uuid)
    })
