/** What an agent gives Rebroid of its host. Containers run on its Docker, so they come with it. */
export type AgentServices = { virtualMachines: boolean; docker: boolean; containerWorkspaces: boolean }

const on = (virtualMachines: boolean, docker = false, containerWorkspaces = false): AgentServices => ({
  virtualMachines,
  docker,
  containerWorkspaces
})

/** Every choice that an agent can be set up for. */
export const agentServiceChoices: readonly AgentServices[] = [
  on(true),
  on(true, true),
  on(true, true, true),
  on(false, true),
  on(false, true, true)
]

export const agentServicesKey = ({ virtualMachines, docker, containerWorkspaces }: AgentServices) =>
  [virtualMachines && 'libvirt', docker && 'docker', containerWorkspaces && 'containers'].filter(Boolean).join('+')

/** Turns one on or off, with what it needs or what needs it. */
export const withAgentService = (
  services: AgentServices,
  service: keyof AgentServices,
  enabled: boolean
): AgentServices => ({
  ...services,
  [service]: enabled,
  ...(service === 'containerWorkspaces' && enabled && { docker: true }),
  ...(service === 'docker' && !enabled && { containerWorkspaces: false })
})
