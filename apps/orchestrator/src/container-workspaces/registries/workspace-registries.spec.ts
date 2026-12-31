import {
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
  type MockInstance,
} from 'vitest';
import { workspaceImages } from '../catalog/workspace-images';
import { templateRequest } from '../testing/template-request';
import {
  admin,
  alice,
  openWorkspaceWorld,
  type WorkspaceWorld,
} from '../testing/workspace-world';

const url = 'https://images.example.com/registry.json';
const digest = `sha256:${'a'.repeat(64)}`;
const file = {
  version: 1,
  name: 'Example',
  images: [
    {
      id: 'editor',
      name: 'Editor',
      description: 'Edits text',
      category: 'office',
      image: `ghcr.io/example/editor@${digest}`,
      argumentsVariable: 'EDITOR_CLI',
      locksMemory: true,
    },
    { id: 'plain', name: 'Plain', image: 'ghcr.io/example/plain:1' },
  ],
};

let world: WorkspaceWorld;
let fetched: MockInstance<typeof fetch>;
const serve = (body: unknown, init?: ResponseInit) =>
  fetched.mockImplementation(() =>
    Promise.resolve(
      new Response(
        typeof body === 'string' ? body : JSON.stringify(body),
        init,
      ),
    ),
  );

beforeEach(async () => {
  world = await openWorkspaceWorld();
  fetched = vi.spyOn(globalThis, 'fetch');
  serve(file);
});
afterEach(() => world.close());

const add = () => world.registries.add(admin, { url });
const editorTemplate = (registryId: string) =>
  world.addTemplate({
    image: { source: 'catalogue', id: `${registryId}:editor` },
  });

it('offers the images of an added registry after those of the release', async () => {
  const { id, name, images } = await add();
  expect({ name, images }).toEqual({ name: 'Example', images: 2 });
  const offered = world.catalog.read().images;
  expect(offered).toHaveLength(workspaceImages.length + 2);
  expect(offered.at(-2)).toEqual({
    id: `${id}:editor`,
    name: 'Editor',
    description: 'Edits text',
    registry: 'Example',
    category: 'office',
    digest,
    pinnedOn: null,
    downloadMb: null,
    defaults: { memoryMb: 2_048, cpus: 1 },
    takesArguments: true,
  });
});

it('still has them after a restart', async () => {
  const { id } = await add();
  const restarted = world.startProcess();
  await restarted.registryRows.onModuleInit();
  expect(restarted.catalog.read().images.at(-1)?.id).toBe(`${id}:plain`);
});

it('starts a container from its image, and looks into it first', async () => {
  const { id } = await add();
  const templateId = await editorTemplate(id);
  const workspace = await world.create(alice, { templateId });
  expect(await world.settled(workspace.id)).toBe(true);
  const row = await world.rows.find(workspace.id);
  expect(row).toMatchObject({
    imageId: `${id}:editor`,
    imageReference: file.images[0].image,
  });
  expect(world.views.view(row!).image).toMatchObject({
    name: 'Editor',
    updateAvailable: false,
  });

  serve({
    ...file,
    images: [{ ...file.images[0], image: 'ghcr.io/example/editor:2' }],
  });
  await world.registries.update(admin, id, { url });
  expect(world.views.view(row!).image.updateAvailable).toBe(true);
});

it('gives an image no right that the file asks for', async () => {
  const { id } = await add();
  const image = world.offered.find(`${id}:editor`);
  expect(image?.start).toEqual({
    reference: file.images[0].image,
    argumentsVariable: 'EDITOR_CLI',
  });
});

it('offers nothing from a removed registry, and says how many templates used it', async () => {
  const { id } = await add();
  const templateId = await editorTemplate(id);
  expect((await world.registries.list(admin)).registries).toEqual([
    expect.objectContaining({ id, templates: 1 }),
  ]);
  await world.registries.remove(admin, id);
  expect((await world.templates.get(admin, templateId)).image.name).toBe(
    'editor',
  );
  await expect(world.create(alice, { templateId })).rejects.toMatchObject({
    response: { code: 'workspace_template_unfit' },
  });
  await expect(world.registries.remove(admin, id)).rejects.toMatchObject({
    status: 404,
  });
});

it('keeps what was there when an update fails', async () => {
  const { id } = await add();
  serve('', { status: 503 });
  await expect(
    world.registries.update(admin, id, { url }),
  ).rejects.toMatchObject({
    response: { code: 'workspace_registry_unavailable' },
  });
  expect(world.offered.find(`${id}:plain`)).toBeDefined();
});

it('refuses the same link twice', async () => {
  await add();
  await expect(add()).rejects.toMatchObject({
    response: { code: 'conflict', fields: ['url'] },
  });
});

it.each([
  ['no JSON', '<html>', 'The file is not JSON.'],
  ['another format', { ...file, version: 2 }, 'version: '],
  [
    'an image without a name',
    { ...file, images: [{ id: 'a', image: 'a/b:1' }] },
    'images.0.name: ',
  ],
  [
    'an id twice',
    { ...file, images: [file.images[0], file.images[0]] },
    'images: Each id can be there once.',
  ],
  [
    'a variable that Rebroid sets',
    {
      ...file,
      images: [{ ...file.images[1], argumentsVariable: 'LD_PRELOAD' }],
    },
    'images.0.argumentsVariable: ',
  ],
  ['a file that is too large', ' '.repeat(1_048_577), 'The file is larger'],
])('refuses %s and says where', async (_, body, message) => {
  serve(body);
  await expect(add()).rejects.toMatchObject({
    response: {
      code: 'workspace_registry_invalid',
      message: expect.stringContaining(message) as string,
    },
  });
  expect(world.registryRows.list()).toEqual([]);
});

it('follows a redirect only to HTTPS', async () => {
  fetched.mockImplementationOnce(() =>
    Promise.resolve(
      new Response(null, { status: 302, headers: { location: '/new.json' } }),
    ),
  );
  await add();
  expect(fetched).toHaveBeenLastCalledWith(
    'https://images.example.com/new.json',
    expect.anything(),
  );

  serve('', { status: 302, headers: { location: 'http://10.0.0.1/' } });
  await expect(
    world.registries.add(admin, { url: `${url}?other` }),
  ).rejects.toMatchObject({
    response: { code: 'workspace_registry_unavailable' },
  });
});

it('is for administrators only', async () => {
  await expect(world.registries.list(alice)).rejects.toMatchObject({
    status: 403,
  });
  fetched.mockClear();
  await expect(world.registries.add(alice, { url })).rejects.toMatchObject({
    status: 403,
  });
  expect(fetched).not.toHaveBeenCalled();
});

it('refuses an image that no registry offers', async () => {
  await expect(
    world.templates.create(
      admin,
      templateRequest({ image: { source: 'catalogue', id: 'gone:editor' } }),
    ),
  ).rejects.toMatchObject({ response: { fields: ['image.id'] } });
});
