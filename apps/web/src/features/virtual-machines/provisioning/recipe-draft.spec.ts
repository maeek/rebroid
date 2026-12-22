import { describe, expect, it } from 'vitest'
import { recipeInput } from '@/server/orchestrator/virtual-machines/recipe-input'
import { recipeOf, type RecipeDraft } from './recipe-draft'

const pool = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'

const draft: RecipeDraft = {
  osPreset: 'ubuntu',
  size: 'medium',
  vcpus: 2,
  memoryMib: 4096,
  disk: {
    source: 'new',
    poolUuid: pool,
    sizeGib: 25,
    volume: null,
    mode: 'linked',
    grow: false
  },
  cdrom: null,
  network: 'network:default',
  fixedIp: null,
  mac: '',
  firmware: 'uefi',
  tpm: false,
  cpuMode: 'host-model',
  diskBus: 'virtio',
  nicModel: 'virtio',
  video: 'virtio',
  clock: 'utc',
  hyperv: false,
  guestAgent: true,
  sound: false,
  autostart: false
}

describe('the recipe the form sends', () => {
  it.each<[string, Partial<RecipeDraft>, boolean]>([
    ['a machine with any address', {}, false],
    ['a machine with addresses of its own', { fixedIp: '192.168.122.40', mac: '52:54:00:AB:CD:EF' }, false],
    ['a machine on a bridge', { network: 'bridge:br0' }, false],
    ['a network and an image that other tools named', { network: 'network:br:0', cdrom: `${pool}/My Disk.iso` }, false],
    ['a machine without a network', { network: null }, false],
    ['a template', { fixedIp: '192.168.122.40' }, true]
  ])('is accepted by the server action for %s', (_, change, forTemplate) => {
    const recipe = recipeOf({ ...draft, ...change }, { forTemplate })
    expect(recipeInput.parse(recipe)).toEqual(recipe)
  })
})
