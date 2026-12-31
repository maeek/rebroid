import { describe, it, expect } from 'vitest';
import {
  containerUpdateOf,
  HostImages,
  imageUpdateOf,
  questionsOf,
  type NamedImage,
  type RegistryRecord,
} from './image-update-state';

const at = Date.parse('2026-12-01T10:00:00.000Z');
const checkedAt = '2026-12-01T10:00:00.000Z';

const image = (changes: Partial<NamedImage> = {}): NamedImage => ({
  id: 'sha256:old',
  repoTags: ['web:1'],
  repoDigests: ['web@sha256:d1'],
  ...changes,
});

const answer = (digest: string, imageId = 'old'): RegistryRecord => ({
  answer: { digests: [digest], imageId, at },
  failedAt: null,
});
const failed: RegistryRecord = { answer: null, failedAt: at };

const records = (known: Record<string, RegistryRecord>) => (name: string) =>
  known[name];

describe('the names a registry can be asked about', () => {
  it.each([
    ['a pulled image', image(), ['web:1']],
    ['one built on the host', image({ repoDigests: [] }), []],
    [
      'one that lost its name',
      image({ repoTags: [], repoDigests: ['web@sha256:d1'] }),
      [],
    ],
    [
      'one that was also tagged on the host',
      image({ repoTags: ['mine:latest', 'web:1', 'web:latest'] }),
      ['web:1', 'web:latest'],
    ],
    [
      'one that Podman built, which has a digest',
      image({
        repoTags: ['localhost/web:1'],
        repoDigests: ['localhost/web@sha256:d1'],
      }),
      [],
    ],
    [
      'one of a registry on the host',
      image({
        repoTags: ['localhost:5000/web:1'],
        repoDigests: ['localhost:5000/web@sha256:d1'],
      }),
      ['localhost:5000/web:1'],
    ],
    [
      'one of Docker Hub that Podman writes in full',
      image({
        repoTags: ['docker.io/library/web:1'],
        repoDigests: ['web@sha256:d1'],
      }),
      ['docker.io/library/web:1'],
    ],
  ])('%s', (_what, one, expected) => {
    expect(questionsOf(one).map(({ reference }) => reference)).toEqual(
      expected,
    );
  });
});

describe('the state of an image', () => {
  const unknown = {
    update: null,
    updateReference: 'web:1',
    updateCheckedAt: null,
  };

  it('is unknown again once the name moved past the answer', () => {
    const pulled = image({ id: 'sha256:new', repoDigests: ['web@sha256:d3'] });
    expect(
      imageUpdateOf(pulled, records({ 'web:1': answer('sha256:d2') })),
    ).toEqual(unknown);
  });
});

describe('the state of a container', () => {
  const lost = image({ repoTags: [] });
  const newer = image({ id: 'sha256:new', repoDigests: ['web@sha256:d2'] });
  const container = { image: 'web:1', imageId: 'sha256:old' };
  const nameless = { ...container, image: 'sha256:0123456789ab' };
  const of = (
    images: NamedImage[],
    known: Record<string, RegistryRecord> = {},
    one = container,
  ) =>
    containerUpdateOf(
      new HostImages(images).questionOf(one, 'web:1'),
      records(known),
    );

  it('is available without a registry when a newer image has the name', () => {
    expect(of([lost, newer])).toBe('available');
    // Also when the engine drops the old image from its list, and while an old answer says it is current.
    expect(of([newer], { 'web:1': answer('sha256:d1') }, nameless)).toBe(
      'available',
    );
  });

  it('is shown with the name to pull, also before anybody asked', () => {
    const shown = (
      images: NamedImage[],
      known: Record<string, RegistryRecord> = {},
    ) => new HostImages(images).stateOf(container, 'web:1', records(known));
    const pull = { updateReference: 'web:1', updateCheckedAt: null };
    expect(shown([image()])).toEqual({ update: null, ...pull });
    expect(shown([image()], { 'web:1': failed })).toEqual({
      update: 'failed',
      updateReference: 'web:1',
      updateCheckedAt: checkedAt,
    });
    expect(shown([lost, newer])).toEqual({ update: 'available', ...pull });
    expect(shown([])).toEqual({ update: null, ...pull });
    expect(shown([image({ repoDigests: [] })])).toEqual({
      update: 'local',
      updateReference: null,
      updateCheckedAt: null,
    });
  });

  it('is asked for by name after the name was removed, whichever image had it', () => {
    expect(
      of([lost], { 'web:1': answer('sha256:d2', 'another') }, nameless),
    ).toBe('available');
  });
});
