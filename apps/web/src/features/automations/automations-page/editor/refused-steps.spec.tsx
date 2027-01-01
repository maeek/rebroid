import { expect, it } from 'vitest'
import { defaultStep } from './builder-utils'
import { refusalsOf } from './refused-steps'
import type { RefusedStep } from '@/shared/model/workflows/refused-step'

const refused: RefusedStep[] = [
  { uses: 'android.deleteFile', kind: 'device', missing: ['applications:manage-files'] },
  { uses: 'screen.tap', kind: 'device', missing: ['applications:control-viewer'] },
  { uses: 'machine.start', kind: 'virtual-machine', missing: ['virtual-machines:start'] }
]

it('finds a refused step on its type, also among the tools of the agent', () => {
  const agent = { ...defaultStep('ai.run'), withJson: JSON.stringify({ capabilities: ['screen.tap'] }) }
  expect(refusalsOf('android', defaultStep('android.deleteFile'), refused)).toHaveLength(1)
  expect(refusalsOf('android', agent, refused).map(({ uses }) => uses)).toEqual(['screen.tap'])
  expect(refusalsOf('virtual-machine', agent, refused)).toEqual([])
})
