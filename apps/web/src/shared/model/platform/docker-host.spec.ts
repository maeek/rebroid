import { expect, it } from 'vitest'
import { dockerRowId, isLocalDockerHost, localDockerHostId } from './docker-host'

const remoteHostId = '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01'

it('tells the host Rebroid runs on from the others', () => {
  expect(isLocalDockerHost(localDockerHostId)).toBe(true)
  expect(isLocalDockerHost(remoteHostId)).toBe(false)
})

it('gives the same image on two hosts two row keys', () => {
  const id = `sha256:${'a'.repeat(64)}`
  expect(dockerRowId({ hostId: localDockerHostId, id })).toBe(`local/${id}`)
  expect(dockerRowId({ hostId: remoteHostId, id })).toBe(`${remoteHostId}/${id}`)
})
