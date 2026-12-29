import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { ContainerMenu } from './runtime-container-menu'
import type { PlatformContainer } from '@/shared/contracts/platform'

const noop = () => undefined

const container = (labels: Record<string, string>) =>
  ({
    hostId: 'local',
    id: 'c1',
    shortId: 'c1',
    names: ['machine-runtime'],
    state: 'running',
    status: 'Up 2 hours',
    applicationId: 'm-1',
    orphaned: false,
    labels
  }) as unknown as PlatformContainer & { hostId: string }

it.each([
  ['a container workspace', { 'com.rebroid.kind': 'container-workspace' }, '/machines/containers/m-1', 'app-window'],
  ['an Android device', {}, '/machines/android/m-1', 'device-mobile']
])('links to %s with the icon of its kind', async (_, labels, href, icon) => {
  render(
    <ContextMenu>
      <ContextMenuTrigger>row</ContextMenuTrigger>
      <ContextMenuContent>
        <ContainerMenu
          container={container(labels)}
          busy={false}
          onInstantAction={noop}
          onAction={noop}
          onRename={noop}
          onDuplicate={noop}
        />
      </ContextMenuContent>
    </ContextMenu>
  )
  fireEvent.contextMenu(screen.getByText('row'))
  const items = await screen.findAllByRole('menuitem')
  const link = items.find(item => item.getAttribute('href') === href)
  expect(link?.innerHTML).toContain(`tabler-icon-${icon} `)
})

it('offers to edit and to duplicate a container that Docker alone looks after', async () => {
  const onDuplicate = vi.fn()
  render(
    <ContextMenu>
      <ContextMenuTrigger>row</ContextMenuTrigger>
      <ContextMenuContent>
        <ContainerMenu
          container={{ ...container({}), applicationId: null, component: null, managed: false }}
          busy={false}
          onInstantAction={noop}
          onAction={noop}
          onRename={noop}
          onDuplicate={onDuplicate}
        />
      </ContextMenuContent>
    </ContextMenu>
  )
  fireEvent.contextMenu(screen.getByText('row'))
  expect(await screen.findByRole('menuitem', { name: 'Edit' })).toHaveAttribute(
    'href',
    '/admin/docker/containers/local/c1/edit'
  )
  fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }))
  expect(onDuplicate).toHaveBeenCalledTimes(1)
})
