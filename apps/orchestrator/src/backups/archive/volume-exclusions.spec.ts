import { volumeExclusions } from './volume-exclusions';

const alwaysExcluded = [
  './data/*/cache',
  './data/*/code_cache',
  './user/*/*/cache',
  './user/*/*/code_cache',
  './user_de/*/*/cache',
  './user_de/*/*/code_cache',
  './dalvik-cache',
  './tombstones',
  './anr',
  './system/dropbox',
];

// Every name in media/<user>/ except Android, and every name in
// media/<user>/Android/ except data, media and obb.
const userFiles = [
  './media/[0-9]*/[!A]*',
  './media/[0-9]*/A',
  './media/[0-9]*/A[!n]*',
  './media/[0-9]*/An',
  './media/[0-9]*/An[!d]*',
  './media/[0-9]*/And',
  './media/[0-9]*/And[!r]*',
  './media/[0-9]*/Andr',
  './media/[0-9]*/Andr[!o]*',
  './media/[0-9]*/Andro',
  './media/[0-9]*/Andro[!i]*',
  './media/[0-9]*/Androi',
  './media/[0-9]*/Androi[!d]*',
  './media/[0-9]*/Android?*',
  './media/[0-9]*/Android/[!dmo]*',
  './media/[0-9]*/Android/d',
  './media/[0-9]*/Android/d[!a]*',
  './media/[0-9]*/Android/da',
  './media/[0-9]*/Android/da[!t]*',
  './media/[0-9]*/Android/dat',
  './media/[0-9]*/Android/dat[!a]*',
  './media/[0-9]*/Android/data?*',
  './media/[0-9]*/Android/m',
  './media/[0-9]*/Android/m[!e]*',
  './media/[0-9]*/Android/me',
  './media/[0-9]*/Android/me[!d]*',
  './media/[0-9]*/Android/med',
  './media/[0-9]*/Android/med[!i]*',
  './media/[0-9]*/Android/medi',
  './media/[0-9]*/Android/medi[!a]*',
  './media/[0-9]*/Android/media?*',
  './media/[0-9]*/Android/o',
  './media/[0-9]*/Android/o[!b]*',
  './media/[0-9]*/Android/ob',
  './media/[0-9]*/Android/ob[!b]*',
  './media/[0-9]*/Android/obb?*',
];

/**
 * Mirrors GNU tar run with `--anchored --no-wildcards-match-slash --wildcards`
 * over `tar -C <volume> .`: a member is skipped when it or one of its parent
 * directories matches a pattern, and wildcards never cross `/`.
 */
function excludedByTar(path: string, patterns: readonly string[]) {
  const matchers = patterns.map((pattern) => globToRegExp(pattern));
  const parts = path.split('/');
  for (let length = 2; length <= parts.length; length += 1) {
    const prefix = parts.slice(0, length).join('/');
    if (matchers.some((matcher) => matcher.test(prefix))) return true;
  }
  return false;
}

function globToRegExp(pattern: string) {
  let source = '';
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === '*') source += '[^/]*';
    else if (char === '?') source += '[^/]';
    else if (char === '[') {
      const end = pattern.indexOf(']', index + 1);
      const body = pattern.slice(index + 1, end);
      source += body.startsWith('!') ? `[^/${body.slice(1)}]` : `[${body}]`;
      index = end;
    } else source += char.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  return new RegExp(`^${source}$`);
}

describe('volumeExclusions', () => {
  it('excludes caches and crash data from every backup', () => {
    expect(volumeExclusions({ skipUserFiles: false })).toEqual(alwaysExcluded);
  });

  it('also excludes user files when asked, keeping app data under Android', () => {
    expect(volumeExclusions({ skipUserFiles: true })).toEqual([
      ...alwaysExcluded,
      ...userFiles,
    ]);
  });

  it.each([
    './data/com.example.game/cache',
    './data/com.example.game/code_cache/startup.prof',
    './user/0/com.example.game/cache/img.png',
    './user/10/com.example.game/code_cache',
    './user_de/0/com.example.game/cache',
    './user_de/10/com.example.game/code_cache/x',
    './dalvik-cache/arm64/system@framework@boot.art',
    './tombstones/tombstone_00',
    './anr/trace_00',
    './system/dropbox/event_log@123.txt',
  ])('always leaves out %s', (path) => {
    expect(
      excludedByTar(path, volumeExclusions({ skipUserFiles: false })),
    ).toBe(true);
    expect(excludedByTar(path, volumeExclusions({ skipUserFiles: true }))).toBe(
      true,
    );
  });

  it.each([
    './data',
    './data/com.example.game',
    './data/com.example.game/databases/save.db',
    './data/com.example.game/shared_prefs/cache.xml',
    './user/0/com.example.game/files/cache',
    './user_de/0/com.example.game/files/save',
    './app/~~abc==/com.example.game-1/base.apk',
    './system',
    './system/packages.xml',
    './system/users/0.xml',
    './misc/adb/adb_keys',
    './media',
    './media/obb/com.example.game/main.1.com.example.game.obb',
    './media/0/Android',
    './media/0/Android/data/com.example.game/files/save.bin',
    './media/0/Android/obb/com.example.game/main.1.obb',
    './media/0/Android/media/com.example.game/clip.mp4',
    './media/10/Android/data/com.example.game/files/save.bin',
  ])('keeps %s when skipping user files', (path) => {
    expect(excludedByTar(path, volumeExclusions({ skipUserFiles: true }))).toBe(
      false,
    );
  });

  it.each([
    './media/0/Download/movie.mp4',
    './media/0/DCIM/Camera/IMG_0001.jpg',
    './media/0/Pictures',
    './media/0/Music/song.mp3',
    './media/0/.thumbnails/1.jpg',
    './media/0/A',
    './media/0/Andro',
    './media/0/Androids',
    './media/0/Alarms/a.ogg',
    './media/10/Movies/x.mkv',
    './media/0/Android/.nomedia',
    './media/0/Android/d',
    './media/0/Android/datax/file',
    './media/0/Android/obbs',
    './media/0/Android/me',
    './media/0/Android/other/file',
  ])('leaves out %s when skipping user files', (path) => {
    expect(excludedByTar(path, volumeExclusions({ skipUserFiles: true }))).toBe(
      true,
    );
  });

  it('keeps user files unless asked to skip them', () => {
    expect(
      excludedByTar(
        './media/0/DCIM/Camera/IMG_0001.jpg',
        volumeExclusions({ skipUserFiles: false }),
      ),
    ).toBe(false);
  });
});
