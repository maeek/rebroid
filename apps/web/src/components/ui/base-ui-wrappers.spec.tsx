import * as React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

describe('Base UI wrapper compatibility', () => {
  it('keeps Button asChild composition', () => {
    render(
      <Button asChild>
        <a href='/machines'>Apps</a>
      </Button>
    )

    expect(screen.getByRole('link', { name: 'Apps' }).getAttribute('href')).toBe('/machines')
    expect(screen.getByRole('link', { name: 'Apps' }).getAttribute('data-slot')).toBe('button')
  })

  it('shows Select item labels instead of raw values', async () => {
    render(
      <Select value='name-asc'>
        <SelectTrigger
          className='w-full'
          aria-label='Sort apps'
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value='name-asc'>Name A-Z</SelectItem>
          <SelectItem value='name-desc'>Name Z-A</SelectItem>
        </SelectContent>
      </Select>
    )

    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: /sort apps/i }).textContent).toContain('Name A-Z')
    })
  })
})
