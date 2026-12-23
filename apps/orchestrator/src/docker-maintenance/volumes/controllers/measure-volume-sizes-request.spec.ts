import { measureVolumeSizesSchema } from '@rebroid/core/contracts/docker';
import { validateRequest } from '../../../common/testing/validate-request';

describe('a request to measure volumes', () => {
  it('measures every volume without a body', async () => {
    await expect(
      validateRequest(measureVolumeSizesSchema, undefined),
    ).resolves.toEqual({});
  });

  it.each([
    ['no volume', { volumeNames: [] }, ['volumeNames']],
    ['one name as text', { volumeNames: 'data' }, ['volumeNames']],
    ['an empty name', { volumeNames: ['data', ''] }, ['volumeNames']],
    [
      'a name that is too long',
      { volumeNames: ['x'.repeat(256)] },
      ['volumeNames'],
    ],
    [
      'too many volumes',
      { volumeNames: Array(1_001).fill('data') },
      ['volumeNames'],
    ],
    ['an unknown field', { force: true }, ['force']],
  ])('refuses %s by the name of the field', async (_, body, fields) => {
    await expect(
      validateRequest(measureVolumeSizesSchema, body),
    ).rejects.toMatchObject({ status: 400, response: { fields } });
  });
});
