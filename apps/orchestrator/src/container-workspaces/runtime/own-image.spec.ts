import { describe, it, expect } from 'vitest';
import { digestOf, selkiesVersionOf } from './own-image';

const digest = (letter: string) => `sha256:${letter.repeat(64)}`;

describe('the Selkies version of an image', () => {
  it.each([
    ['a variable', { Env: ['PATH=/bin', 'SELKIES_VERSION=2.3.1'] }, []],
    ['a label', { Labels: { 'org.example.selkies': 'v2.3.1' } }, []],
    [
      'a build step',
      {},
      [
        'RUN echo hello',
        'RUN curl -o /tmp/s https://example.test/selkies/v2.3.1/selkies.tar.gz',
      ],
    ],
  ])('is read from %s', (_what, Config, history) => {
    expect(selkiesVersionOf({ Config }, history)).toBe('2.3.1');
  });

  it('is not known where nothing names a release', () => {
    expect(selkiesVersionOf({}, [])).toBeNull();
    expect(
      selkiesVersionOf(
        { Config: { Env: ['SELKIES_PORT=3000', 'APP_VERSION=1.2.3'] } },
        ['RUN git clone https://example.test/selkies'],
      ),
    ).toBeNull();
    expect(
      selkiesVersionOf({ Config: null, RepoDigests: null }, []),
    ).toBeNull();
  });
});

describe('the digest of an image', () => {
  it('is that of the repository it is named by', () => {
    const RepoDigests = [
      `ghcr.io/other/app@${digest('a')}`,
      `ghcr.io/example/app@${digest('b')}`,
    ];
    expect(digestOf({ RepoDigests }, 'ghcr.io/example/app:1.0')).toBe(
      digest('b'),
    );
    expect(digestOf({ RepoDigests }, 'ghcr.io/none/app:1.0')).toBeNull();
  });

  it('is found whichever way Docker Hub is written', () => {
    const RepoDigests = [`debian@${digest('a')}`];
    for (const reference of ['debian', 'debian:13', 'docker.io/library/debian'])
      expect(digestOf({ RepoDigests }, reference)).toBe(digest('a'));
  });

  it('is the one in the name, also where the engine has none', () => {
    expect(digestOf({}, `localhost:5000/app@${digest('c')}`)).toBe(digest('c'));
    expect(digestOf({}, 'localhost:5000/app')).toBeNull();
  });
});
