'use client'

import { useEffect, useRef, useState } from 'react'
import { IconCheck } from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ChoiceTiles } from '@/components/ui/choice-tiles'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { useAction } from '@/hooks/use-action'
import { cn } from '@/lib/utils'
import { connectAssistantAction } from '@/server/users/actions/assistant-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { assistantTools, type AssistantSummary, type AssistantTool } from '@/shared/contracts/assistant'
import { fullAssistantAccess, type AssistantAccess } from '@/shared/model/settings/assistant-access'
import { assistantPresets, type AssistantPreset } from '@/shared/model/settings/assistant-rules'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import { accessOfPreset, isPresetBlocked } from '../access/access-presets'
import { boundsOf, type Bounds } from '../access/assistant-areas-model'
import { StartingPoints } from '../access/starting-points'
import { AssistantLogo } from '../assistant-logo'
import { AssistantSetup } from './assistant-setup'
import { defaultExpiryDays, ExpiryField } from './expiry-field'
import type { AssistantAccount } from '@/shared/model/settings/assistant-account'

/** Manage machines, or the most below it that the bounds leave something of its own. */
const firstPreset = (bounds: Bounds): AssistantPreset =>
  assistantPresets
    .slice(0, assistantPresets.indexOf('manage') + 1)
    .filter(preset => !isPresetBlocked(preset, bounds))
    .at(-1) ?? 'look'

const Heading = ({ children }: { children: string }) => <h2 className='font-medium touch:text-lg/6'>{children}</h2>

const ConnectForm = ({
  bounds,
  maxExpiryDays,
  loading = false,
  onConnected
}: {
  bounds: Bounds
  maxExpiryDays: number
  loading?: boolean
  onConnected?: (assistant: AssistantSummary, token: string) => void
}) => {
  const t = useTranslations('settingsAssistants.connect')
  const [tool, setTool] = useState<AssistantTool>('claudeCode')
  // Until somebody types one, the name is that of the tool.
  const [typedName, setTypedName] = useState<string | null>(null)
  const [preset, setPreset] = useState(() => firstPreset(bounds))
  const [expiryDays, setExpiryDays] = useState(() => defaultExpiryDays(maxExpiryDays))
  const { run, pending, failure } = useAction()
  const disabled = pending || loading
  const name = typedName ?? (tool === 'other' ? '' : t(`tools.${tool}`))
  const connect = () =>
    run(async () => {
      const { assistant, credential } = unwrapActionResult(
        await connectAssistantAction({
          name,
          tool,
          // No access of its own follows whatever the administrator allows, also later.
          access: preset === 'everything' ? null : accessOfPreset(preset),
          expiryDays
        })
      )
      onConnected?.(assistant, credential)
    })
  return (
    <form
      className='grid min-w-0 gap-8'
      onSubmit={event => {
        event.preventDefault()
        void connect()
      }}
    >
      <div className='@container/assistants grid min-w-0 gap-3'>
        <Heading>{t('tool')}</Heading>
        <ChoiceTiles
          label={t('tool')}
          value={tool}
          disabled={disabled}
          onValueChange={setTool}
          options={assistantTools.map(value => ({
            value,
            title: t(`tools.${value}`),
            detail: t(`details.${value}`),
            // The wrapper keeps the size and color of the logo, which a bare icon takes from the tile.
            leading: (
              <span>
                <AssistantLogo tool={value} />
              </span>
            )
          }))}
          className='@min-[40rem]/assistants:grid-cols-3'
        />
      </div>
      <div className='@container/rule-areas grid min-w-0 gap-3'>
        <div className='grid min-w-0 gap-1'>
          <Heading>{t('access')}</Heading>
          <p className='text-sm text-foreground-muted'>{t('accessHint')}</p>
        </div>
        <StartingPoints
          label={t('access')}
          value={preset}
          bounds={bounds}
          disabled={disabled}
          loading={loading}
          onChange={setPreset}
        />
      </div>
      <fieldset
        disabled={disabled}
        className='grid max-w-2xl min-w-0 gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]'
      >
        <legend className='sr-only'>{t('details.legend')}</legend>
        <FormField
          label={t('name')}
          layout='vertical'
        >
          <Input
            name='name'
            maxLength={100}
            required
            autoComplete='off'
            value={name}
            onChange={event => setTypedName(event.target.value)}
          />
        </FormField>
        <ExpiryField
          maxDays={maxExpiryDays}
          value={expiryDays}
          onChange={setExpiryDays}
        />
      </fieldset>
      {failure ? <Notice tone='danger'>{failure.message}</Notice> : null}
      <div>
        <MutationButton
          type='submit'
          disabled={loading || !name.trim()}
          pending={pending}
          pendingLabel={t('pending')}
        >
          {t('submit')}
        </MutationButton>
      </div>
    </form>
  )
}

/** The last step: what to paste into the tool. */
const Connected = ({ assistant, token }: { assistant: AssistantSummary; token: string }) => {
  const t = useTranslations('settingsAssistants.connect')
  const heading = useRef<HTMLHeadingElement>(null)
  // It takes the place of the form, whose button had the focus.
  useEffect(() => heading.current?.focus(), [])
  return (
    <div className='grid min-w-0 gap-5'>
      <div className='flex min-w-0 items-center gap-3'>
        <AssistantLogo tool={assistant.tool} />
        <div className='grid min-w-0 gap-0.5'>
          <h2
            ref={heading}
            tabIndex={-1}
            className='flex min-w-0 items-center gap-2 font-medium outline-none touch:text-lg/6'
          >
            <span className='min-w-0 [overflow-wrap:anywhere]'>{t('ready', { name: assistant.name })}</span>
            <IconCheck
              aria-hidden
              className='size-4 shrink-0 text-success'
            />
          </h2>
          <p className='text-sm text-foreground-muted'>
            {t.rich('readyHint', {
              link: chunks => (
                <ResourceLink href={pagePath('/automations/mcp/[assistantId]', { assistantId: assistant.id })}>
                  {chunks}
                </ResourceLink>
              )
            })}
          </p>
        </div>
      </div>
      <div className={cn(panelSurfaceClassName, 'min-w-0 border-0 px-6 py-5 max-sm:px-4')}>
        <AssistantSetup
          tool={assistant.tool}
          token={token}
        />
      </div>
      <div>
        <Button
          asChild
          variant='secondary'
        >
          <Link href={pagePath('/automations/mcp')}>{t('done')}</Link>
        </Button>
      </div>
    </div>
  )
}

/** Connects an AI assistant: which tool, what it can do, then what to paste into it. */
export const ConnectAssistantPage = ({
  limit,
  account,
  maxExpiryDays
}: {
  limit: AssistantAccess
  account: AssistantAccount
  maxExpiryDays: number
}) => {
  const t = useTranslations('settingsAssistants.connect')
  const router = useRouter()
  // The token is kept in this page only. Leaving the page forgets it.
  const [connected, setConnected] = useState<{ assistant: AssistantSummary; token: string } | null>(null)
  return (
    <StandardPage className='gap-2'>
      <CompactPageHeader
        page='/automations/mcp/connect'
        description={connected ? undefined : t('description')}
      />
      <PageContent>
        {connected ? (
          <Connected {...connected} />
        ) : (
          <ConnectForm
            bounds={boundsOf(limit, account)}
            maxExpiryDays={maxExpiryDays}
            onConnected={(assistant, token) => {
              setConnected({ assistant, token })
              router.refresh()
            }}
          />
        )}
      </PageContent>
    </StandardPage>
  )
}

const noBounds = boundsOf(fullAssistantAccess, { isPlatformAdmin: true, permissions: {} })

export const ConnectAssistantLoading = () => {
  const t = useTranslations('settingsAssistants.connect')
  return (
    <StandardPage className='gap-2'>
      <CompactPageHeader
        page='/automations/mcp/connect'
        description={t('description')}
      />
      <PageContent>
        <ConnectForm
          bounds={noBounds}
          maxExpiryDays={90}
          loading
        />
      </PageContent>
    </StandardPage>
  )
}
