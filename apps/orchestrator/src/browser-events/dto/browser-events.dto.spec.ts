import { featureFlagKeys } from '../../feature-flags/feature-flag.registry';
import {
  createBrowserEventsTokenSchema,
  revokeBrowserEventsSchema,
} from './browser-events.dto';

const token = { userId: 'alice', scope: 'owner', feeds: [featureFlagKeys[0]] };

describe('browser event requests', () => {
  it.each([
    ['no feed', { feeds: [] }],
    ['every feed', { feeds: [...featureFlagKeys] }],
    ['the scope of an administrator', { scope: 'all' }],
  ])('accept a token for %s', (_, change) => {
    const body = { ...token, ...change };
    expect(createBrowserEventsTokenSchema.parse(body)).toEqual(body);
  });

  it.each([
    ['userId', { userId: '' }],
    ['userId', { userId: ' alice' }],
    ['userId', { userId: 'x'.repeat(201) }],
    ['scope', { scope: 'none' }],
    ['feeds', { feeds: [featureFlagKeys[0], featureFlagKeys[0]] }],
    ['feeds', { feeds: ['unknown'] }],
    ['feeds', { feeds: undefined }],
    [undefined, { more: 1 }],
  ])('refuse a token by %s: %j', (field, change) => {
    const { error } = createBrowserEventsTokenSchema.safeParse({
      ...token,
      ...change,
    });
    expect(error?.issues[0].path[0]).toBe(field);
  });

  it('revoke 1 to 256 accounts', () => {
    const accepts = (ownerUserIds: string[]) =>
      revokeBrowserEventsSchema.safeParse({ ownerUserIds }).success;
    expect(
      [1, 256].map((count) => Array(count).fill('alice')).map(accepts),
    ).toEqual([true, true]);
    expect([[], Array(257).fill('alice'), ['alice ']].map(accepts)).toEqual([
      false,
      false,
      false,
    ]);
  });
});
