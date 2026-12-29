import { containerMountTypes, restartPolicyNames } from '@rebroid/core/contracts/docker-values'
import { useTranslations } from 'next-intl'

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
