import { createNoInputAction } from '../shared/definition-builders'

export const startMachineAction = createNoInputAction({ uses: 'machine.start', iconKey: 'play' })

export const shutdownMachineAction = createNoInputAction({
  uses: 'machine.shutdown',
  iconKey: 'power'
})

export const forceOffMachineAction = createNoInputAction({
  uses: 'machine.forceOff',
  iconKey: 'power'
})

export const restartMachineAction = createNoInputAction({
  uses: 'machine.restart',
  iconKey: 'rotate'
})
