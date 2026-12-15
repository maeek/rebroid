import type { AutomationAiProviderModelRole } from './provider-form-model'
import type { AutomationAiProviderModel } from '@/shared/contracts/ai-provider'

/** Model purposes in display order. Labels live in `settingsOrchestrator.ai.purposes.<role>`. */
export const modelPurposes: { role: AutomationAiProviderModelRole }[] = [
  { role: 'controller' },
  { role: 'planner' },
  { role: 'vision' }
]

export const normalizeModelRoles = (roles: AutomationAiProviderModelRole[]): AutomationAiProviderModelRole[] => {
  const selected = new Set(roles)
  if (selected.has('planner')) selected.add('controller')
  return modelPurposes.map(purpose => purpose.role).filter(role => selected.has(role))
}

export const modelPurposeText = (
  roles: AutomationAiProviderModelRole[],
  labels: { purpose: (role: AutomationAiProviderModelRole) => string; none: string }
) =>
  modelPurposes
    .filter(purpose => roles.includes(purpose.role))
    .map(purpose => labels.purpose(purpose.role))
    .join(', ') || labels.none

export const defaultModelFor = (models: AutomationAiProviderModel[], role: AutomationAiProviderModelRole) =>
  models.find(model => model.enabled && model.roles.includes(role) && model.defaultFor.includes(role)) ??
  models.find(model => model.enabled && model.roles.includes(role))

// Match the API's first-enabled fallback so the draft previews the defaults that will be saved.
export const normalizeModelDefaults = (models: AutomationAiProviderModel[]): AutomationAiProviderModel[] => {
  const normalized = models.map(model => ({ ...model, roles: normalizeModelRoles(model.roles) }))
  const defaults = modelPurposes.map(({ role }) => ({ role, selected: defaultModelFor(normalized, role) }))
  return normalized.map(model => ({
    ...model,
    defaultFor: defaults.filter(item => item.selected === model).map(item => item.role)
  }))
}
