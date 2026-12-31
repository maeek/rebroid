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
});
