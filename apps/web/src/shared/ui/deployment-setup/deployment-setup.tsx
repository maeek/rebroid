'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogActions } from '@/components/ui/dialog-actions'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { cn } from '@/lib/utils'
import { composeSnippet, type ComposePartId } from '@/shared/model/deployment/compose-parts'
import { CopyBlock } from '@/shared/ui/copy-block'
import { DocsLink } from '@/shared/ui/docs-link'
import { YamlTokens } from '@/shared/ui/yaml-tokens'
import type { DocsReference } from '@/shared/model/docs-links'

const partMessages = {
  'docker-socket': 'dockerSocket',
  'local-libvirt': 'localLibvirt',
  'display-sidecar': 'displaySidecar',
  'firewall-agent': 'firewallAgent',
  'stream-relay': 'streamRelay',
  'external-adb': 'externalAdb',
  'ocr-sidecar': 'ocrSidecar'
} as const satisfies Record<ComposePartId, string>

const applyCommand = 'docker compose up -d'

type DeploymentSetupProps = {
  /** The feature, as the page calls it. */
  name: string
  docs: DocsReference
  parts: readonly ComposePartId[]
}

const DeploymentSetupDialog = ({
  name,
  docs,
  parts,
  open,
  onOpenChange
}: DeploymentSetupProps & { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const t = useTranslations('sharedUi.deploymentSetup')
  const tCommon = useTranslations('common.actions')
  const snippet = composeSnippet(parts)
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <ResponsiveDialogContent dialogClassName='sm:max-w-3xl'>
        <ResponsiveDialogBody>
          <div className='grid gap-1 pe-8'>
            <ResponsiveDialogTitle>{t('title', { name })}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
          </div>
          <dl
            aria-label={t('parts')}
            className='grid gap-3 text-sm'
          >
            {parts.map(part => (
              <div
                key={part}
                className='grid gap-0.5'
              >
                <dt className='font-medium'>{t(`part.${partMessages[part]}.name`)}</dt>
                <dd className='text-foreground-muted'>{t(`part.${partMessages[part]}.description`)}</dd>
              </div>
            ))}
          </dl>
          <CopyBlock
            label={t('file')}
            description={
              <>
                {t('fileDescription')} {t('merge')}
              </>
            }
            value={snippet}
          >
            <YamlTokens value={snippet} />
          </CopyBlock>
          <CopyBlock
            label={t('apply')}
            description={t('applyDescription')}
            value={applyCommand}
          />
          <DialogActions
            leading={
              <DocsLink
                to={docs}
                className='min-h-9 text-sm sm:me-auto'
              >
                {t('documentation')}
              </DocsLink>
            }
            cancelLabel={tCommon('close')}
          />
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

/** Opens what to add to the Compose file: a button where the feature is missing, otherwise a text link. */
const DeploymentSetupButton = ({ look, ...setup }: DeploymentSetupProps & { look: 'button' | 'link' }) => {
  const t = useTranslations('sharedUi.deploymentSetup')
  const [open, setOpen] = useState(false)
  return (
    <>
      {look === 'button' ? (
        <Button
          type='button'
          size='sm'
          variant='secondary'
          aria-label={t('setUpFor', { name: setup.name })}
          onClick={() => setOpen(true)}
        >
          {t('setUp')}
        </Button>
      ) : (
        <button
          type='button'
          aria-label={t('composeFor', { name: setup.name })}
          className='inline-flex cursor-pointer items-center rounded-control text-foreground-muted underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11'
          onClick={() => setOpen(true)}
        >
          {t('compose')}
        </button>
      )}
      <DeploymentSetupDialog
        {...setup}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  )
}

/** Under the text of a feature: what to add to the Compose file, if it needs anything there, and its guide. */
export const DeploymentSetupLinks = ({
  className,
  missing = false,
  ...setup
}: DeploymentSetupProps & {
  className?: string
  /** The deployment lacks something, so the setup is a button. */
  missing?: boolean
}) => {
  const t = useTranslations('sharedUi.deploymentSetup')
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-xs touch:text-sm', className)}>
      {setup.parts.length ? (
        <DeploymentSetupButton
          {...setup}
          look={missing ? 'button' : 'link'}
        />
      ) : null}
      <DocsLink
        to={setup.docs}
        label={t('documentationFor', { name: setup.name })}
        className='text-foreground-muted underline hover:text-foreground touch:min-h-11'
      >
        {t('documentation')}
      </DocsLink>
    </div>
  )
}
