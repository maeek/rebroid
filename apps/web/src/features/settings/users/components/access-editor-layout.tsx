'use client'

import { useState, type ReactNode } from 'react'
import { IconGauge, IconInfoCircle, IconShieldCheck, IconUser, IconUsers } from '@tabler/icons-react'
import { DraftFieldLabel } from '@/components/ui/modified-indicator'
import { Section } from '@/components/ui/section'
import { TabsRoot, TabsList, TabsTrigger, TabsPanel } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import motion from '@/shared/ui/resource-navigation-motion.module.css'

export const AccessEditorLayout = ({
  identity,
  access,
  permissions,
  permissionsAction,
  quotas,
  quotasDescription = 'Resource limits for applications and sessions. Changes apply when you save.',
  loading = false
}: {
  identity: ReactNode
  access?: ReactNode
  permissions: ReactNode
  permissionsAction?: ReactNode
  quotas: ReactNode
  quotasDescription?: string
  loading?: boolean
}) => {
  const [selectedTab, setSelectedTab] = useState<string>()
  const tab = selectedTab ?? 'account'
  const IdentityIcon = access ? IconUser : IconInfoCircle
  return (
    <TabsRoot
      value={tab}
      onValueChange={next => {
        if (next !== tab) setSelectedTab(next)
      }}
      className={cn('grid min-w-0 gap-6', selectedTab && motion.revealPanel)}
    >
      <TabsList
        ariaLabel={access ? 'User settings' : 'Group settings'}
        variant='resource'
      >
        <TabsTrigger
          value='account'
          icon={<IdentityIcon className='size-3.5' />}
        >
          {access ? 'Account' : 'Details'}
        </TabsTrigger>
        {access ? (
          <TabsTrigger
            value='groups'
            icon={<IconUsers className='size-3.5' />}
          >
            Groups
          </TabsTrigger>
        ) : null}
        <TabsTrigger
          value='permissions'
          icon={<IconShieldCheck className='size-3.5' />}
        >
          Permissions
        </TabsTrigger>
        <TabsTrigger
          value='quotas'
          icon={<IconGauge className='size-3.5' />}
        >
          Quotas
        </TabsTrigger>
      </TabsList>
      <TabsPanel value='account'>
        <div className='grid min-w-0 gap-6'>{identity}</div>
      </TabsPanel>
      {access ? (
        <TabsPanel value='groups'>
          <Section
            title={<DraftFieldLabel field='groupIds'>Group membership</DraftFieldLabel>}
            aria-label='Group membership'
            description='Later groups take precedence when permissions or quotas conflict. The Administrators group always grants full access.'
            surface='plain'
          >
            {access}
          </Section>
        </TabsPanel>
      ) : null}
      <TabsPanel value='permissions'>
        <Section
          aria-label='Permissions'
          actions={permissionsAction}
          description={
            access
              ? 'Group membership determines this user’s permissions. Changing membership affects this account. Editing a group’s permissions affects all its members.'
              : 'Grant or deny permissions for members. Not set leaves a permission to other groups; later groups take precedence.'
          }
          surface='plain'
        >
          {permissions}
        </Section>
      </TabsPanel>
      <TabsPanel value='quotas'>
        <Section
          aria-label='Quotas'
          description={quotasDescription}
          surface='plain'
        >
          {quotas}
        </Section>
      </TabsPanel>
      {loading ? (
        <span
          className='sr-only'
          role='status'
        >
          Loading settings
        </span>
      ) : null}
    </TabsRoot>
  )
}
