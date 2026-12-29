import { containerMountTypes, restartPolicyNames } from '@rebroid/core/contracts/docker-values'
import { useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import { cpuLimit, memoryLimitMib, type DraftProblem } from './container-draft'

/** A type of mount in words. One that Rebroid does not know keeps the name the engine gave it. */
export const useMountTypeName = () => {
  const t = useTranslations('platformContainerEdit.mounts.types')
  return (type: string) => {
    const known = containerMountTypes.find(name => name === type)
    return known ? t(known) : type
  }
}

/** A restart policy in words, or the name of an unknown one. */
export const useRestartPolicyName = () => {
  const t = useTranslations('platformContainerEdit.limits.policies')
  return (policy: string) => {
    const known = restartPolicyNames.find(name => name === policy)
    return known ? t(known) : policy
  }
}

/** What to say about a problem of a field, or nothing without one. */
export const useProblemText = () => {
  const t = useTranslations('platformContainerEdit.problems')
  const { number } = useFormatters()
  return (problem: DraftProblem | undefined, hostCpus: number | null = null) => {
    if (!problem) return undefined
    if (problem === 'memory') return t(problem, { min: number(memoryLimitMib.min) })
    if (problem === 'cpus') return t(problem, { min: number(cpuLimit.min), max: number(hostCpus ?? cpuLimit.max) })
    return t(problem)
  }
}
