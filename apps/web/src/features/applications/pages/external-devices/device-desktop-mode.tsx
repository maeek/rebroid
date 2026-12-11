'use client'

import { useState } from 'react'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { sendBff } from '@/lib/http/bff'
import { externalDeviceBffPath } from '@/shared/contracts/external-device'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { DetailFields } from '@/shared/ui/detail-fields'
import { androidVersionLabel, desktopModeVerdict, oneUiVersionLabel } from './device-desktop-mode-verdict'
import type { ExternalDeviceDesktopMode } from '@/shared/contracts/external-device'

const offered = (dex: unknown, second: boolean) => {
  if (dex) return 'DeX desktop'
  return second ? 'Second display' : 'Phone screen only'
}

export function ExternalDeviceDesktopModeCheck({ deviceId, attachmentId }: { deviceId: string; attachmentId: string }) {
  const [pending, setPending] = useState(false)
  const [report, setReport] = useState<ExternalDeviceDesktopMode>()
  const [error, setError] = useState('')
  const check = async () => {
    setPending(true)
    setError('')
    try {
      setReport(
        await sendBff<ExternalDeviceDesktopMode>(`${externalDeviceBffPath}/${deviceId}`, {
          action: 'desktopMode',
          attachmentId
        })
      )
    } catch (cause) {
      setReport(undefined)
      setError(cause instanceof Error ? cause.message : 'Could not check the device displays.')
    } finally {
      setPending(false)
    }
  }
  const verdict = report && desktopModeVerdict(report)
  return (
    <Section
      title='Extra displays'
      description='Checks whether the live screen can open Samsung DeX or a second display besides the phone screen.'
      surface='panel'
      contentClassName='gap-4'
    >
      <MutationButton
        className='w-fit'
        variant='outline'
        pending={pending}
        pendingLabel='Checking…'
        onClick={() => void check()}
      >
        {report ? 'Check again' : 'Check displays'}
      </MutationButton>
      {error ? <Notice tone='danger'>{error}</Notice> : null}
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
              { label: 'Manufacturer', value: report.manufacturer || 'Not reported' },
              { label: 'Model', value: report.model || 'Not reported' },
              { label: 'Android', value: androidVersionLabel(report) },
              { label: 'One UI', value: oneUiVersionLabel(report.oneUi) },
              {
                label: 'Found at connection',
                value: offered(report.attachmentDesktopMode, report.attachmentVirtualDisplays)
              },
              {
                label: 'Offered on the live screen',
                value: offered(report.recordedDesktopMode, report.recordedVirtualDisplays)
              },
              {
                label: 'DeX components',
                value: report.dexPackages.length ? report.dexPackages.join('\n') : 'None listed',
                code: report.dexPackages.length > 0,
                fullWidth: true
              },
              {
                label: 'Checked',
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
