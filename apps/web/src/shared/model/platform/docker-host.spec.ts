import { expect, it } from 'vitest'
import { dockerRowId, isLocalDockerHost, localDockerHostId, withHostName } from './docker-host'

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

it('names the host of a row only while the list covers more than one', () => {
  const local = { id: localDockerHostId, name: 'This machine' }
  const lab = { id: remoteHostId, name: 'Lab' }
  expect(withHostName({ hosts: [local] }, { hostName: 'This machine' }, 'data')).toBe('data')
  expect(withHostName({ hosts: [local, lab] }, { hostName: 'Lab' }, 'data')).toBe('data · Lab')
})
