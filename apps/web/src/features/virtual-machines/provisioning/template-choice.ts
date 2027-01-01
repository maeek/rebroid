import { pagePath, withQuery } from '@/shared/navigation/path'
import type { VirtualMachineTemplate } from '@/shared/contracts/virtual-machines'

/** Whether the account has as many machines of the template as it may. */
export const isUsedUp = ({ maxPerUser, ownedByCaller }: VirtualMachineTemplate) =>
  maxPerUser !== null && ownedByCaller >= maxPerUser

/** The page of a new machine, with the template chosen. */
export const newMachineFromTemplateHref = (template: VirtualMachineTemplate) =>
  withQuery(pagePath('/machines/new/vm'), { template: template.id })

const rank = (template: VirtualMachineTemplate) => {
  if (!template.enabled) return 2
  return isUsedUp(template) ? 1 : 0
}

/** The ones that can be used come first. */
export const byUse = (templates: readonly VirtualMachineTemplate[]) => templates.toSorted((a, b) => rank(a) - rank(b))
