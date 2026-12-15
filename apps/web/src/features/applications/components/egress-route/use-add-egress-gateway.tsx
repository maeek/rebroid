'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import { AddEgressGatewayDialog } from '@/shared/ui/network/add-egress-gateway-dialog'
import { useEgressRouteApi } from './egress-route-api'
import type { EgressGatewayOption } from '@/shared/contracts/egress-gateways'

type InPlaceGatewayAdd = {
  /** Whether this person can add a gateway here. */
  available: boolean
  /** Opens the add dialog. */
  start: () => void
  /** The options with the gateways added here, until the list read from the server has them. */
  withAdded: (options: EgressGatewayOption[]) => EgressGatewayOption[]
  /** Mount it next to the picker; null while adding is unavailable. */
  dialog: ReactNode
}

/**
 * Adds a gateway without leaving a picker. The new gateway joins the options at once and `onAdded` selects it; the
 * caller's own list catches up when it reads the options again.
 */
export const useAddEgressGateway = (
  canManageGateways: boolean,
  onAdded: (option: EgressGatewayOption) => void
): InPlaceGatewayAdd => {
  const t = useTranslations('applications.components.egressRoute.added')
  const { addGateway } = useEgressRouteApi()
  const [open, setOpen] = useState(false)
  const [added, setAdded] = useState<EgressGatewayOption[]>([])
  const available = canManageGateways && addGateway !== undefined

  const withAdded = (options: EgressGatewayOption[]) => {
    const missing = added.filter(option => !options.some(listed => listed.id === option.id))
    return missing.length ? [...options, ...missing] : options
  }

  const dialog =
    available && addGateway ? (
      <AddEgressGatewayDialog
        open={open}
        api={addGateway}
        onOpenChange={setOpen}
        onCreated={gateway => {
          const option: EgressGatewayOption = { id: gateway.id, name: gateway.name, state: gateway.state }
          setAdded(current => [...current.filter(listed => listed.id !== option.id), option])
          onAdded(option)
          toast({
            title: t('title', { name: gateway.name }),
            description: t('description'),
            variant: 'success'
          })
        }}
      />
    ) : null

  return { available, start: () => setOpen(true), withAdded, dialog }
}
