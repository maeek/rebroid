/** The query-cache key of the machine list (`VirtualMachineList`): the event stream patches it and actions update it. */
export const virtualMachineListQueryKey = ['virtual-machines', 'machines'] as const

/** The accounts an administrator may give a machine to (`VirtualMachineAccount[]`). */
export const virtualMachineAccountsQueryKey = ['virtual-machines', 'accounts'] as const
