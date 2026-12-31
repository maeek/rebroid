import { describe, it, expect } from 'vitest';
import { imageMatchesReference } from './image-reference-match';

const image = {
  id: 'sha256:abc',
  repoTags: ['redroid/redroid:14.0.0-latest', 'alpine:latest'],
  repoDigests: ['redroid/redroid@sha256:def'],
};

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
});
