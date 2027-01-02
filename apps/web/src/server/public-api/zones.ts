import { createZoneSchema, updateZoneSchema, zoneSchema } from '@rebroid/core/contracts/zones'
import { z } from 'zod'
import { createZoneAction, deleteZoneAction, updateZoneAction } from '@/server/orchestrator/zones/actions'
import { readZone, readZones } from '@/server/orchestrator/zones/reads'
import { resource } from './operation'
import { done, doneAfter, resultOf } from './virtual-machine-view'

const zoneView = z.object(zoneSchema.shape)

/** Zones say what accounts may do, as groups do, so the same scopes cover them. */
const zones = resource('groups:read', 'groups:write')

export const zoneOperations = [
  zones.get(
    '/zones',
    'List zones',
    {
      assistant: { rule: 'admin.read', name: 'zone.list', short: ['id', 'name', 'enabled', 'hostIds', 'everyone'] },
      description:
        'A zone lets its accounts create and start machines on its hosts. Administrators can use every host without one.',
      response: z.array(zoneView)
    },
    () => readZones()
  ),
  zones.get(
    '/zones/{id}',
    'Read a zone',
    {
      assistant: {
        rule: 'admin.read',
        name: 'zone.get',
        short: ['name', 'enabled', 'hostIds', 'everyone', 'userIds', 'groupIds']
      },
      response: zoneView
    },
    ({ params }) => readZone(params.id)
  ),
  zones.post(
    '/zones',
    'Create a zone',
    {
      assistant: {
        rule: 'admin.users',
        name: 'zone.create',
        workflow: {
          done: 'at-once',
          creates: { output: 'zone', undo: { uses: 'rebroid.zone.delete', field: 'zone', with: {} } }
        }
      },
      body: z.strictObject(createZoneSchema.shape),
      response: zoneView,
      status: 201
    },
    (_, body) => resultOf(createZoneAction(body))
  ),
  zones.patch(
    '/zones/{id}',
    'Change a zone',
    {
      assistant: { rule: 'admin.users', name: 'zone.update' },
      description:
        'A list that is given replaces the one the zone has. Accounts that lose a host can still open and stop their machines there, but not start them.',
      body: z.strictObject(updateZoneSchema.shape),
      response: zoneView
    },
    ({ params }, body) => resultOf(updateZoneAction({ id: params.id, ...body }))
  ),
  zones.delete(
    '/zones/{id}',
    'Delete a zone',
    {
      assistant: { rule: 'admin.delete', name: 'zone.delete', losesData: true },
      description: 'Its hosts and accounts stay. The default zone cannot be deleted.',
      response: done
    },
    ({ params }) => doneAfter(deleteZoneAction(params.id))
  )
]
