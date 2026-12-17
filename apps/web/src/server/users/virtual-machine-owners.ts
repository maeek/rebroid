import 'server-only'
import { toPublicUser } from '@/server/auth/user-model'
import { readUsersFile } from '@/server/auth/user-store'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'

/**
 * Every account, with whether it can own virtual machines: enabled, and either an administrator or allowed to view
 * machines. Owned machines can belong to an account that lost that right, so the list keeps all of them.
 */
export const listVirtualMachineAccounts = async (): Promise<VirtualMachineAccount[]> => {
  const file = await readUsersFile()
  return file.users
    .map(user => toPublicUser(file, user))
    .map(user => ({
      id: user.id,
      name: user.name || user.username,
      username: user.username,
      canOwn: !user.disabled && (user.isPlatformAdmin || user.effectivePermissions['virtual-machines:view'] === true)
    }))
}

export const canOwnVirtualMachines = async (userId: string) =>
  (await listVirtualMachineAccounts()).some(account => account.id === userId && account.canOwn)
