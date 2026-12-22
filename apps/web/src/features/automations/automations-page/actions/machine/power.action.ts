import { createNoInputAction } from '../shared/definition-builders'

export const startMachineAction = createNoInputAction({ uses: 'machine.start', category: 'Power', iconKey: 'play' })

export const shutdownMachineAction = createNoInputAction({
  uses: 'machine.shutdown',
  category: 'Power',
  iconKey: 'power'
})

export const forceOffMachineAction = createNoInputAction({
  uses: 'machine.forceOff',
  category: 'Power',
  iconKey: 'power'
})

export const restartMachineAction = createNoInputAction({
  uses: 'machine.restart',
  category: 'Power',
  iconKey: 'rotate'
})
