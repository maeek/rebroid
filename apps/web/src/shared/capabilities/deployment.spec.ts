import { expect, it } from 'vitest'
import { neededComposeParts } from './deployment'

it('names what the feature itself needs while the features it depends on are supported', () => {
  expect(neededComposeParts(['feature.container-workspaces'], () => true)).toEqual(['firewall-agent', 'stream-relay'])
  expect(neededComposeParts(['feature.egress-gateways'], () => true)).toEqual([])
})

it('adds what an unsupported dependency needs, however deep it is', () => {
  expect(neededComposeParts(['feature.egress-gateways'], () => false)).toEqual(['firewall-agent'])
  expect(neededComposeParts(['feature.external-devices'], () => false)).toEqual([
    'docker-socket',
    'display-sidecar',
    'external-adb'
  ])
  expect(neededComposeParts(['feature.external-devices'], key => key !== 'feature.docker')).toEqual(['external-adb'])
})
