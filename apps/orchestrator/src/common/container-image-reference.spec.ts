import { describe, it, expect } from 'vitest';
import { resolveContainerImage } from './container-image-reference';

describe('resolveContainerImage', () => {
  it('leaves images with explicit registry untouched', () => {
    expect(
      resolveContainerImage('localhost:5000/app:1', 'registry.internal'),
    ).toBe('localhost:5000/app:1');
    expect(
      resolveContainerImage('example.com/org/app', 'registry.internal'),
    ).toBe('example.com/org/app');
    expect(
      resolveContainerImage(' localhost/redroid:1 ', 'registry.internal'),
    ).toBe('localhost/redroid:1');
  });

  it('prepends registry for relative images', () => {
    expect(
      resolveContainerImage('redroid/redroid:14', 'registry.internal'),
    ).toBe('registry.internal/redroid/redroid:14');
  });

  it.each([
    ['ubuntu:22.04', 'registry.internal/ubuntu:22.04'],
    ['ubuntu', 'registry.internal/ubuntu'],
    ['localhost', 'registry.internal/localhost'],
    ['app@sha256:abc', 'registry.internal/app@sha256:abc'],
  ])(
    'treats single-segment %s as a name, not a registry host',
    (image, expected) => {
      expect(resolveContainerImage(image, 'registry.internal/')).toBe(expected);
    },
  );

  it('leaves names untouched when no registry is configured', () => {
    expect(resolveContainerImage(' app-image:1 ', null)).toBe('app-image:1');
    expect(resolveContainerImage('app-image', '  ')).toBe('app-image');
    expect(resolveContainerImage('app-image:1', '  ')).toBe('app-image:1');
  });
});
