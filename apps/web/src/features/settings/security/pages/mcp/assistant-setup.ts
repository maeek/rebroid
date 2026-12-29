/** The AI tools whose setup the page writes. `other` is the format that most of them share. */
export const assistantTools = ['claudeCode', 'codex', 'other'] as const
export type AssistantTool = (typeof assistantTools)[number]

/** Stands for the token until there is one. */
export const tokenPlaceholder = '<token>'

/** What a person pastes to connect a tool: a command for the terminal, or a part of its settings file. */
export const assistantSetup = (tool: AssistantTool, address: string, token: string) => {
  if (tool === 'claudeCode')
    return `claude mcp add --transport http rebroid --scope user ${address} --header "Authorization: Bearer ${token}"`
  if (tool === 'codex')
    return `[mcp_servers.rebroid]\nurl = "${address}"\nhttp_headers = { "Authorization" = "Bearer ${token}" }`
  const rebroid = { type: 'http', url: address, headers: { Authorization: `Bearer ${token}` } }
  return JSON.stringify({ mcpServers: { rebroid } }, null, 2)
}
