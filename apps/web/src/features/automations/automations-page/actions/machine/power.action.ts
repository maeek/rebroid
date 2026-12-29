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

export const pauseMachineAction = createNoInputAction({ uses: 'machine.pause', iconKey: 'pause' })

export const resumeMachineAction = createNoInputAction({ uses: 'machine.resume', iconKey: 'play' })

export const resetMachineAction = createNoInputAction({ uses: 'machine.reset', iconKey: 'rotate' })

export const readMachineStateAction = createNoInputAction({ uses: 'machine.readState', iconKey: 'search' })
