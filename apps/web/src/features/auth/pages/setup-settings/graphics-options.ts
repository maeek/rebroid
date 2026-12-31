import type { SetupSettingsFacts } from '@/shared/contracts/first-setup'
import type { useTranslations } from 'next-intl'

const vendorNames: Readonly<Record<string, string>> = { amd: 'AMD', intel: 'Intel', nvidia: 'NVIDIA' }

/** The choice that means no GPU, because a choice has to be a text. */
export const softwareRendering = 'software'

/** Software and each GPU of the server. A GPU that is in use stays, also when it was not found. */
export const graphicsOptions = (
  { graphics, renderDevice }: SetupSettingsFacts['android'],
  t: ReturnType<typeof useTranslations<'auth.setupSettings.android'>>
) => {
  const known = graphics.some(({ path }) => path === renderDevice)
  const devices =
    renderDevice && !known ? [...graphics, { path: renderDevice, vendor: 'other', usable: true }] : graphics
  const nameOf = (vendor: string) => (vendorNames[vendor] ? t('gpuOf', { vendor: vendorNames[vendor] }) : t('gpu'))
  return [
    { value: softwareRendering, label: t('software'), disabled: false },
    ...devices.map(({ path, vendor, usable }) => {
      const gpu = nameOf(vendor)
      const alone = devices.filter(other => nameOf(other.vendor) === gpu).length === 1
      return {
        value: path,
        label: alone ? gpu : t('gpuWithDevice', { gpu, device: path.split('/').at(-1) ?? path }),
        disabled: !usable
      }
    })
  ]
}
