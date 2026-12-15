import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { IpRangeList, IpRangeListItem } from './ip-range-list'

const ranges = (cidrs: string[]) => (
  <IpRangeList label='Ranges'>
    {cidrs.map(cidr => (
      <IpRangeListItem
        key={cidr}
        cidr={cidr}
      />
    ))}
  </IpRangeList>
)

describe('IpRangeListItem', () => {
  it('says how many addresses each range covers', () => {
    render(ranges(['192.0.2.10/32', '10.0.0.0/24', '10.20.0.0/16', '0.0.0.0/0']))

    expect(screen.getByText('Single address')).toBeVisible()
    expect(screen.getByText('256 addresses')).toBeVisible()
    expect(screen.getByText('65,536 addresses')).toBeVisible()
    expect(screen.getByText('All IPv4 addresses')).toBeVisible()
  })

  it('uses Polish plural forms and number grouping', () => {
    renderWithLocale(ranges(['192.0.2.10/32', '10.0.0.0/30', '10.0.0.0/24', '10.20.0.0/16']), 'pl')

    expect(screen.getByText('Pojedynczy adres')).toBeVisible()
    expect(screen.getByText('4 adresy')).toBeVisible()
    expect(screen.getByText('256 adresów')).toBeVisible()
    expect(screen.getByText(/^65\s536 adresów$/)).toBeVisible()
  })
})
