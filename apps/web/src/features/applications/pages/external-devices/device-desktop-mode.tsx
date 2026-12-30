'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { useAction } from '@/hooks/use-action'
import { sendBff } from '@/lib/http/bff'
import { externalDeviceBffPath } from '@/shared/contracts/external-device'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { DetailFields } from '@/shared/ui/detail-fields'
import { androidVersionLabel, desktopModeVerdict, oneUiVersionLabel } from './device-desktop-mode-verdict'
import type { ExternalDeviceDesktopMode } from '@/shared/contracts/external-device'

const offered = (dex: unknown, second: boolean) => {
  if (dex) return 'dex'
  return second ? 'second' : 'phone'
}

export function ExternalDeviceDesktopModeCheck({ deviceId, attachmentId }: { deviceId: string; attachmentId: string }) {
  const t = useTranslations('applications.externalDevices')
  const { run, pending } = useAction()
  const [report, setReport] = useState<ExternalDeviceDesktopMode>()
  const check = () =>
    run(
      async () => {
        setReport(undefined)
        setReport(
          await sendBff<ExternalDeviceDesktopMode>(`${externalDeviceBffPath}/${deviceId}`, {
            action: 'desktopMode',
            attachmentId
          })
        )
      },
      { failed: t('desktopMode.failed') }
    )
  const verdict = report && desktopModeVerdict(t, report)
  return (
    <Section
      title={t('desktopMode.title')}
      description={t('desktopMode.description')}
      surface='panel'
      contentClassName='gap-4'
    >
      <MutationButton
        className='w-fit'
        variant='outline'
        pending={pending}
        pendingLabel={t('desktopMode.checking')}
        onClick={() => void check()}
      >
        {report ? t('desktopMode.checkAgain') : t('desktopMode.check')}
      </MutationButton>
      {report && verdict ? (
        <>
          <Notice
            tone={verdict.tone}
            title={verdict.title}
          >
            {verdict.description}
          </Notice>
          <DetailFields
            fields={[
              { label: t('desktopMode.fields.manufacturer'), value: report.manufacturer || t('profile.notReported') },
              { label: t('desktopMode.fields.model'), value: report.model || t('profile.notReported') },
              { label: t('desktopMode.fields.android'), value: androidVersionLabel(t, report) },
              { label: t('desktopMode.fields.oneUi'), value: oneUiVersionLabel(t, report.oneUi) },
              {
                label: t('desktopMode.fields.foundAtConnection'),
                value: t(
                  `desktopMode.offered.${offered(report.attachmentDesktopMode, report.attachmentVirtualDisplays)}`
                )
              },
              {
                label: t('desktopMode.fields.offeredOnLiveScreen'),
                value: t(`desktopMode.offered.${offered(report.recordedDesktopMode, report.recordedVirtualDisplays)}`)
              },
              {
                label: t('desktopMode.fields.dexComponents'),
                value: report.dexPackages.length ? report.dexPackages.join('\n') : t('desktopMode.fields.noneListed'),
                code: report.dexPackages.length > 0,
                fullWidth: true
              },
              {
                label: t('desktopMode.fields.checked'),
                value: (
                  <DateTimeValue
                    compact
                    className='text-sm text-foreground touch:text-base'
                    value={report.checkedAt}
                  />
                )
              }
            ]}
          />
        </>
      ) : null}
    </Section>
  )
}
