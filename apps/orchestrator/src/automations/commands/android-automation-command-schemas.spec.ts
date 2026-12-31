import { describe, it, expect } from 'vitest';
import {
  filePushSchema,
  fileSchema,
} from './android-automation-command-schemas';

describe('android automation command schemas', () => {
  it('keeps file step paths inside user storage', () => {
    expect(fileSchema.parse({ path: '/sdcard/Download/a.txt' })).toEqual({
      path: '/sdcard/Download/a.txt',
    });
    for (const path of [
      '/system/bin/input',
      '/data/local/tmp/tool',
      '/sdcard/../system/bin/screencap',
    ]) {
      expect(fileSchema.safeParse({ path }).success).toBe(false);
      expect(
        filePushSchema.safeParse({ path, contentBase64: '' }).success,
      ).toBe(false);
    }
  });
});
