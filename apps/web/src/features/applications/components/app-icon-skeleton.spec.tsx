import type { CSSProperties, ReactElement } from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AppIconSkeleton } from '@/features/applications/components/app-icon-skeleton'
import { AppIcon } from '@/shared/ui/app-icon/app-icon'
import { appIconSquircleStyle } from '@/shared/ui/app-icon/app-icon-shape'

describe('AppIconSkeleton', () => {
  it('uses the same squircle mask as the ready app icon', () => {
    render(<AppIcon appName='Maps' />)
    const appIconSkeleton = AppIconSkeleton({}) as ReactElement<{ style: CSSProperties }>

    expect(screen.getByText('MAP').style.maskImage).toBe(appIconSquircleStyle.maskImage)
    expect(appIconSkeleton.props.style.maskImage).toBe(appIconSquircleStyle.maskImage)
  })
})
