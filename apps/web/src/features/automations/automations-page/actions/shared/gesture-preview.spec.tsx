import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { WorkflowMachineTypeContext } from '../../steps/shared/workflow-machine-type'
import { GesturePreview, type RelativePoint } from './gesture-preview'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const drawn = (type: WorkflowMachineType | null, start: RelativePoint, end: RelativePoint) => {
  const html = renderToStaticMarkup(
    <WorkflowMachineTypeContext.Provider value={type}>
      <GesturePreview
        start={start}
        end={end}
      />
    </WorkflowMachineTypeContext.Provider>
  )
  const [width, height] = /aspect-\[(\d+)\/(\d+)\]/.exec(html)!.slice(1).map(Number)
  const line = /width:([\d.]+)%;transform:rotate\(([-\d.]+)deg\)/.exec(html)!
  return { ratio: width / height, width: Number(line[1]), angle: Number(line[2]) }
}

const corner = { x: 0, y: 0 }
const opposite = { x: 1, y: 1 }

it.each([
  ['virtual-machine', 1.6],
  ['android', 0.64],
  [null, 0.64]
] as const)('draws the screen of %s in the shape %s, with the line on its diagonal', (type, ratio) => {
  const line = drawn(type, corner, opposite)
  expect(line.ratio).toBeCloseTo(ratio)
  expect(line.angle).toBeCloseTo((Math.atan(1 / ratio) * 180) / Math.PI)
  expect(line.width).toBeCloseTo(Math.hypot(1, 1 / ratio) * 100)
})

it('keeps a level line as long as the screen is wide', () => {
  expect(drawn('virtual-machine', corner, { x: 1, y: 0 })).toMatchObject({ angle: 0, width: 100 })
})
