import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'

/** The name of the account that owns a machine, or null without an owner or when the account is not known. */
export const ownerName = (accounts: readonly VirtualMachineAccount[], ownerUserId: string | null) =>
  ownerUserId === null ? null : (accounts.find(account => account.id === ownerUserId)?.name ?? null)
