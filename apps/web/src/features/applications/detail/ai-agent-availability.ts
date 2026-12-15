'use client'

import { createContext, useContext } from 'react'

/**
 * Whether an enabled AI provider offers an enabled model, read on the server with the app page so the AI agent is
 * there from the first paint or absent. Previews and loading skeletons outside a page keep the tool's place.
 */
export const AiAgentAvailabilityContext = createContext(true)

export const useAiAgentAvailable = () => useContext(AiAgentAvailabilityContext)
