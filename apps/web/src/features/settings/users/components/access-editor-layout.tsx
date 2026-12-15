'use client'

import { useState, type ReactNode } from 'react'
import { IconGauge, IconInfoCircle, IconShieldCheck, IconUser, IconUsers } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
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
  quotasDescription,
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
  const t = useTranslations('settingsUsers.editor')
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
        ariaLabel={access ? t('userTabs') : t('groupTabs')}
        variant='resource'
      >
        <TabsTrigger
          value='account'
          icon={<IdentityIcon className='size-3.5' />}
        >
          {access ? t('tabs.account') : t('tabs.details')}
        </TabsTrigger>
        {access ? (
          <TabsTrigger
            value='groups'
            icon={<IconUsers className='size-3.5' />}
          >
            {t('tabs.groups')}
          </TabsTrigger>
        ) : null}
        <TabsTrigger
          value='permissions'
          icon={<IconShieldCheck className='size-3.5' />}
        >
          {t('tabs.permissions')}
        </TabsTrigger>
        <TabsTrigger
          value='quotas'
          icon={<IconGauge className='size-3.5' />}
        >
          {t('tabs.quotas')}
        </TabsTrigger>
      </TabsList>
      <TabsPanel value='account'>
        <div className='grid min-w-0 gap-6'>{identity}</div>
      </TabsPanel>
      {access ? (
        <TabsPanel value='groups'>
          <Section
            title={<DraftFieldLabel field='groupIds'>{t('membership.title')}</DraftFieldLabel>}
            aria-label={t('membership.title')}
            description={t('membership.description')}
            surface='plain'
          >
            {access}
          </Section>
        </TabsPanel>
      ) : null}
      <TabsPanel value='permissions'>
        <Section
          aria-label={t('tabs.permissions')}
          actions={permissionsAction}
          description={access ? t('permissions.userDescription') : t('permissions.groupDescription')}
          surface='plain'
        >
          {permissions}
        </Section>
      </TabsPanel>
      <TabsPanel value='quotas'>
        <Section
          aria-label={t('tabs.quotas')}
          description={quotasDescription ?? t('quotas.description')}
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
          {t('loading')}
        </span>
      ) : null}
    </TabsRoot>
  )
}
