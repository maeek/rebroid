import { it, expect } from 'vitest';
import type Dockerode from 'dockerode';
import {
  platformContainerFromInfo,
  platformContainerFromInspect,
} from './platform-container';

const device = {
  'com.rebroid.managed': 'true',
  'com.rebroid.application-id': 'app-1',
};

it.each([
  ['a device from before the kind label', device, 'android'],
  [
    'another kind of machine',
    { ...device, 'com.rebroid.kind': 'container-workspace' },
    'container-workspace',
  ],
  ['a container Rebroid does not manage', {}, null],
])('reads the kind of %s from a list row and an inspect', (_, Labels, kind) => {
  expect(
    platformContainerFromInfo({
      Id: 'container-1',
      Names: ['/machine'],
      Created: 1,
      Labels,
    } as unknown as Dockerode.ContainerInfo).kind,
  ).toBe(kind);
  expect(
    platformContainerFromInspect({
      Id: 'container-1',
      Name: '/machine',
      Created: '2026-12-01T00:00:00Z',
      Config: { Labels },
    } as unknown as Dockerode.ContainerInspectInfo).kind,
  ).toBe(kind);
});
