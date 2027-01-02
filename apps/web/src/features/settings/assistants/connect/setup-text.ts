import type { AssistantTool } from '@/shared/contracts/assistant'

/**
 * What a person pastes to connect a tool: a command for the terminal, or a part of its settings file. Claude Code keeps
 * the server it knows under a name, so a new token needs the old one removed first.
 */
export const assistantSetup = (tool: AssistantTool, address: string, token: string, renews = false) => {
  if (tool === 'claudeCode')
    return [
      ...(renews ? ['claude mcp remove rebroid --scope user'] : []),
      `claude mcp add --transport http rebroid --scope user ${address} --header "Authorization: Bearer ${token}"`
    ].join('\n')
  if (tool === 'codex')
    return `[mcp_servers.rebroid]\nurl = "${address}"\nhttp_headers = { "Authorization" = "Bearer ${token}" }`
  const rebroid = { type: 'http', url: address, headers: { Authorization: `Bearer ${token}` } }
  return JSON.stringify({ mcpServers: { rebroid } }, null, 2)
}
