import type { useTranslations } from 'next-intl'

/** The Egress gateways page's messages, for helpers that build text outside a component. */
export type EgressGatewayTranslator = ReturnType<typeof useTranslations<'platformEgressGateways'>>
