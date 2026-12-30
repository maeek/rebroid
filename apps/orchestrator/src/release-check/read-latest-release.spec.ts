import { readLatestRelease } from './read-latest-release';

const answer = (body: unknown, status = 200) =>
  jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
const read = () => readLatestRelease(new AbortController().signal);

afterEach(() => jest.restoreAllMocks());

it('reads the version and links to its notes on GitHub', async () => {
  const request = answer({
    tag_name: 'v1.1.0',
    published_at: '2027-01-10T12:00:00Z',
    html_url: 'https://elsewhere.example',
    body: 'Notes',
  });
  await expect(read()).resolves.toEqual({
    version: 'v1.1.0',
    url: 'https://github.com/maeek/rebroid/releases/tag/v1.1.0',
    publishedAt: '2027-01-10T12:00:00Z',
  });
  expect(request.mock.calls[0][0]).toBe(
    'https://api.github.com/repos/maeek/rebroid/releases/latest',
  );
});

it.each([
  ['a pre-release', { tag_name: 'v1.1.0-rc.1' }],
  ['a tag that is no version', { tag_name: 'nightly' }],
  ['an answer without a tag', {}],
])('refuses %s', async (_, body) => {
  answer(body);
  await expect(read()).rejects.toThrow();
});

it('fails when GitHub refuses', async () => {
  answer({ message: 'rate limit' }, 403);
  await expect(read()).rejects.toThrow('GitHub answered with status 403.');
});
