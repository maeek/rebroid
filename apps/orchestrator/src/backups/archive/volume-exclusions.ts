/**
 * GNU tar exclude patterns for a device volume (the device's `/data`), relative
 * to the volume root. The volume archive helper runs tar over `.` with
 * `--anchored --no-wildcards-match-slash --wildcards`, so `*` never crosses `/`
 * and an excluded directory is skipped with everything below it.
 */
export function volumeExclusions(options: {
  skipUserFiles: boolean;
}): string[] {
  const exclusions = [...regeneratedData];
  if (options.skipUserFiles) exclusions.push(...userFiles);
  return exclusions;
}

// Caches, compiled code and crash data that Android regenerates. App data in
// data/, user*/, app/ and system/ (apart from dropbox) is never excluded.
const regeneratedData = [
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

// Shared storage of each Android user (media/<user id>/, the device's
// /sdcard). Only app data under Android/data, Android/obb and Android/media is
// kept. The shared media/obb directory is not a user directory and is kept.
const userStorage = './media/[0-9]*';
const userFiles = [
  ...namesOtherThan(userStorage, ['Android']),
  ...namesOtherThan(`${userStorage}/Android`, ['data', 'media', 'obb']),
];

/**
 * Tar has no negated excludes, so this spells out every name in `directory`
 * that differs from all of `kept`, walking the kept names one character at a
 * time: a name either leaves every kept name at some character, stops early,
 * or runs past the end of a kept name.
 */
function namesOtherThan(directory: string, kept: readonly string[]) {
  const patterns: string[] = [];
  const visit = (prefix: string) => {
    const continuing = kept.filter(
      (name) => name.startsWith(prefix) && name.length > prefix.length,
    );
    const nextChars = [
      ...new Set(continuing.map((name) => name[prefix.length])),
    ].sort();
    if (prefix && !kept.includes(prefix))
      patterns.push(`${directory}/${prefix}`);
    if (nextChars.length)
      patterns.push(`${directory}/${prefix}[!${nextChars.join('')}]*`);
    else if (kept.includes(prefix)) patterns.push(`${directory}/${prefix}?*`);
    for (const char of nextChars) visit(prefix + char);
  };
  visit('');
  return patterns;
}
