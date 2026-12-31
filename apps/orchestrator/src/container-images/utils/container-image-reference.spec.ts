import { describe, it, expect } from 'vitest';
import { validateContainerImageBuildReference } from './container-image-reference';

describe('container image build reference validation', () => {
  it('accepts local tags, registry ports, and sha256 digests', () => {
    expect(
      validateContainerImageBuildReference(
        'local/redroid-microg:14',
        'Base image',
      ),
    ).toBe('local/redroid-microg:14');
    expect(
      validateContainerImageBuildReference(
        'localhost:5000/redroid/redroid:14',
        'Base image',
      ),
    ).toBe('localhost:5000/redroid/redroid:14');
    expect(
      validateContainerImageBuildReference(
        'registry.example.test/rebroid/base:14@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'Base image',
      ),
    ).toBe(
      'registry.example.test/rebroid/base:14@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    );
  });

  it('rejects traversal and malformed references', () => {
    expect(() =>
      validateContainerImageBuildReference('../redroid:14', 'Base image'),
    ).toThrow(/Base image/);
    expect(() =>
      validateContainerImageBuildReference(
        'registry//redroid:14',
        'Base image',
      ),
    ).toThrow(/Base image/);
  });
});
