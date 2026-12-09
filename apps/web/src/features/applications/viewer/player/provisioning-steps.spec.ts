import { describe, expect, it } from 'vitest'
import { getProvisioningSteps } from './provisioning-steps'

describe('provisioning steps', () => {
  it('marks earlier steps done and the current stage in progress', () => {
    const steps = getProvisioningSteps({
      status: 'provisioning',
      lifecycleStage: 'android_booting',
      apkOriginalName: 'shop.apk',
      uploadedApkId: 'apk-1'
    })
    expect(steps?.map(step => [step.id, step.state])).toEqual([
      ['image', 'done'],
      ['resources', 'done'],
      ['container', 'done'],
      ['boot', 'current'],
      ['apk', 'pending']
    ])
  })

  it('omits APK installation for a device without an APK and is absent outside provisioning', () => {
    const app = { lifecycleStage: 'image_pulling', apkOriginalName: null, uploadedApkId: null } as const
    expect(getProvisioningSteps({ ...app, status: 'provisioning' })?.map(step => step.id)).toEqual([
      'image',
      'resources',
      'container',
      'boot'
    ])
    expect(getProvisioningSteps({ ...app, status: 'running' })).toBeNull()
  })
})
