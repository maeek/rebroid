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

  it('is unknown until a registry was asked', () => {
    expect(imageUpdateOf(image(), records({}))).toEqual(unknown);
  });

  it.each([
    ['current', answer('sha256:d1')],
    ['available', answer('sha256:d2')],
    ['failed', failed],
    // The last good answer stays.
    ['available', { ...answer('sha256:d2'), failedAt: at + 1 }],
  ])('is %s', (update, record) => {
    expect(imageUpdateOf(image(), records({ 'web:1': record }))).toEqual({
      update,
      updateReference: 'web:1',
      updateCheckedAt: checkedAt,
    });
  });

  it('is current after a pull brought what the registry has', () => {
    const pulled = image({ id: 'sha256:new', repoDigests: ['web@sha256:d2'] });
    expect(
      imageUpdateOf(pulled, records({ 'web:1': answer('sha256:d2') })).update,
    ).toBe('current');
  });

  it('is unknown again once the name moved past the answer', () => {
    const pulled = image({ id: 'sha256:new', repoDigests: ['web@sha256:d3'] });
    expect(
      imageUpdateOf(pulled, records({ 'web:1': answer('sha256:d2') })),
    ).toEqual(unknown);
  });

  it('does not ask about an image that is listed under its digest', () => {
    const name = `web@sha256:${'d'.repeat(64)}`;
    const pinned = image({ repoTags: [name], repoDigests: [name] });
    expect(questionsOf(pinned)).toEqual([]);
    expect(imageUpdateOf(pinned, records({})).update).toBeNull();
  });

  it('tells apart an image of the host and one without a name', () => {
    const nothing = { updateReference: null, updateCheckedAt: null };
    expect(imageUpdateOf(image({ repoDigests: [] }), records({}))).toEqual({
      update: 'local',
      ...nothing,
    });
    expect(imageUpdateOf(image({ repoTags: [] }), records({}))).toEqual({
      update: null,
      ...nothing,
    });
  });

  it.each([
    ['available', { b: 'sha256:d2', a: 'sha256:d1' }, 'web:b'],
    ['current', { a: 'sha256:d1', b: 'sha256:d1' }, 'web:a'],
    [null, { a: 'sha256:d1' }, 'web:b'],
  ])(
    'with two names is %s, and says of which',
    (update, digests, updateReference) => {
      const known = Object.fromEntries(
        Object.entries(digests).map(([tag, digest]) => [
          `web:${tag}`,
          answer(digest),
        ]),
      );
      expect(
        imageUpdateOf(image({ repoTags: ['web:a', 'web:b'] }), records(known)),
      ).toMatchObject({ update, updateReference });
    },
  );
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

  it('is that of its image', () => {
    expect(of([image()])).toBeNull();
    expect(of([image()], { 'web:1': answer('sha256:d1') })).toBe('current');
    expect(of([image()], { 'web:1': answer('sha256:d2') })).toBe('available');
    expect(of([image()], { 'web:1': failed })).toBeNull();
  });

  it('is available without a registry when a newer image has the name', () => {
    expect(of([lost, newer])).toBe('available');
    // Also when the engine drops the old image from its list, and while an old answer says it is current.
    expect(of([newer], { 'web:1': answer('sha256:d1') }, nameless)).toBe(
      'available',
    );
  });

  it('is unknown when the image with the name was built on the host', () => {
    expect(of([lost, { ...newer, repoDigests: [] }])).toBeNull();
  });

  it('is unknown when the engine does not list its image and still shows its name', () => {
    expect(of([newer])).toBeNull();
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

  it('knows an id with and without the kind of its digest', () => {
    expect(of([image({ id: 'old' })], { 'web:1': answer('sha256:d1') })).toBe(
      'current',
    );
  });

  it('is asked for by name after the name was removed, whichever image had it', () => {
    expect(
      of([lost], { 'web:1': answer('sha256:d2', 'another') }, nameless),
    ).toBe('available');
  });
});
