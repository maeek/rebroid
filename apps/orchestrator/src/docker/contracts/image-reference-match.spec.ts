import { describe, it, expect } from 'vitest';
import {
  imageMatchesReference,
  normalizeImageReference,
} from './image-reference-match';

const image = {
  id: 'sha256:abc',
  repoTags: ['redroid/redroid:14.0.0-latest', 'alpine:latest'],
  repoDigests: ['redroid/redroid@sha256:def'],
};

describe('normalizeImageReference', () => {
  it.each([
    ['redroid/redroid', 'redroid/redroid:latest'],
    ['docker.io/redroid/redroid:14', 'redroid/redroid:14'],
    ['docker.io/library/alpine', 'alpine:latest'],
    ['localhost:5000/runtime', 'localhost:5000/runtime:latest'],
    ['ghcr.io/owner/image:1', 'ghcr.io/owner/image:1'],
    ['redroid/redroid@sha256:def', 'redroid/redroid@sha256:def'],
  ])('writes %s as %s', (reference, expected) => {
    expect(normalizeImageReference(reference)).toBe(expected);
  });
});

describe('imageMatchesReference', () => {
  it('matches a configured reference by tag, digest or image ID', () => {
    expect(
      imageMatchesReference(image, 'docker.io/redroid/redroid:14.0.0-latest'),
    ).toBe(true);
    expect(imageMatchesReference(image, 'docker.io/library/alpine')).toBe(true);
    expect(imageMatchesReference(image, 'redroid/redroid@sha256:def')).toBe(
      true,
    );
    expect(imageMatchesReference(image, 'sha256:abc')).toBe(true);
  });

  it('does not match another tag or an empty reference', () => {
    expect(imageMatchesReference(image, 'redroid/redroid:13.0.0-latest')).toBe(
      false,
    );
    expect(imageMatchesReference(image, 'redroid/redroid')).toBe(false);
    expect(imageMatchesReference(image, ' ')).toBe(false);
  });
});
